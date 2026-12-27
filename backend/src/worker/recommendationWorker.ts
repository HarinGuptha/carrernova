import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPersonalizedRecommendations, type CandidateData } from '../jobs/match';
import { fetchConfiguredJobs } from '../jobs/ingest';
import type { Job } from '../jobs/types';
import type { IndiaSearchCriteria } from '../jobs/jobsforceindia';
import {
  QueuePollingError,
  queuePollingLogDetails,
  queuePollingRetryDelay,
} from './workerDiagnostics';

const maxAttempts = 5;

type RecommendationJob = {
  job_id: string;
  user_id: string;
  attempt_count: number;
  locked_at: string;
};

type RecommendationBuild = ReturnType<typeof buildPersonalizedRecommendations>;
type JobFetchResult = Awaited<ReturnType<typeof fetchConfiguredJobs>>;
type GeneratedRecommendations = {
  recommendations: RecommendationBuild['recommendations'];
  failedSources: string[];
  removeStale: boolean;
};

type WorkerDependencies = {
  fetchJobs: (criteria?: IndiaSearchCriteria) => Promise<JobFetchResult>;
  buildRecommendations: (candidate: CandidateData, jobs: Job[]) => RecommendationBuild;
  sleep: (milliseconds: number) => Promise<void>;
  logger: Pick<Console, 'info' | 'warn' | 'error'>;
};

type WorkerOptions = Partial<WorkerDependencies> & {
  pollIntervalMs?: number;
};

class RecommendationProcessingError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'RecommendationProcessingError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseJob(value: unknown): RecommendationJob {
  if (
    !isRecord(value)
    || typeof value.job_id !== 'string'
    || typeof value.user_id !== 'string'
    || typeof value.attempt_count !== 'number'
    || !Number.isSafeInteger(value.attempt_count)
    || typeof value.locked_at !== 'string'
    || !Number.isFinite(Date.parse(value.locked_at))
  ) {
    throw new Error('The recommendation queue returned incomplete job data.');
  }

  return {
    job_id: value.job_id,
    user_id: value.user_id,
    attempt_count: value.attempt_count,
    locked_at: value.locked_at,
  };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}

function candidateFromProfile(value: unknown): CandidateData | null {
  if (!isRecord(value)) return null;
  const preferences = isRecord(value.preferences) ? value.preferences : {};
  const locationDetails = isRecord(preferences.locationDetails) ? preferences.locationDetails : {};
  const reviewedProfile = isRecord(value.reviewed_profile) ? value.reviewed_profile : {};

  return {
    preferences: {
      targetRole: stringValue(preferences.targetRole),
      domain: stringValue(preferences.domain),
      dreamCompany: stringValue(preferences.dreamCompany),
      location: stringValue(preferences.location),
      workMode: stringValue(preferences.workMode),
      experienceLevel: stringValue(preferences.experienceLevel),
      employmentType: stringValue(preferences.employmentType),
      locationDetails: {
        city: stringValue(locationDetails.city),
        state: stringValue(locationDetails.state),
        country: stringValue(locationDetails.country),
        countryCode: stringValue(locationDetails.countryCode),
      },
    },
    reviewedProfile: {
      skills: stringList(reviewedProfile.skills),
      education: stringList(reviewedProfile.education),
      experience: stringList(reviewedProfile.experience),
      projects: stringList(reviewedProfile.projects),
      certifications: stringList(reviewedProfile.certifications),
      headline: stringValue(reviewedProfile.headline),
    },
  };
}

function canGenerate(candidate: CandidateData) {
  const preferences = candidate.preferences;
  return Boolean(
    preferences?.targetRole?.trim()
      && preferences.domain?.trim()
      && preferences.location?.trim()
      && preferences.workMode?.trim()
      && preferences.experienceLevel?.trim()
      && candidate.reviewedProfile?.skills?.some((skill) => skill.trim()),
  );
}

function recommendationPayload(recommendation: RecommendationBuild['recommendations'][number]) {
  return {
    job_id: recommendation.jobId,
    source: recommendation.source,
    source_job_id: recommendation.sourceJobId,
    match_score: recommendation.matchScore,
    matched_skills: recommendation.matchedSkills,
    missing_skills: recommendation.missingSkills,
    match_reasons: recommendation.matchReasons,
    job_snapshot: recommendation,
  };
}

function indiaCriteria(candidate: CandidateData): IndiaSearchCriteria {
  const preferences = candidate.preferences ?? {};
  return {
    countryCode: preferences.locationDetails?.countryCode,
    country: preferences.locationDetails?.country,
    city: preferences.locationDetails?.city,
    state: preferences.locationDetails?.state,
    targetRole: preferences.targetRole,
    domain: preferences.domain,
    workMode: preferences.workMode,
    employmentType: preferences.employmentType,
    experienceLevel: preferences.experienceLevel,
    skills: candidate.reviewedProfile?.skills,
  };
}

function sameCandidate(left: CandidateData, right: CandidateData) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export class RecommendationProcessingWorker {
  private readonly dependencies: WorkerDependencies;
  private readonly pollIntervalMs: number;

  constructor(
    private readonly client: SupabaseClient,
    options: WorkerOptions = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 3000;
    this.dependencies = {
      fetchJobs: options.fetchJobs ?? fetchConfiguredJobs,
      buildRecommendations: options.buildRecommendations ?? buildPersonalizedRecommendations,
      sleep: options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))),
      logger: options.logger ?? console,
    };
  }

  async run(signal?: AbortSignal): Promise<void> {
    let consecutiveFailures = 0;
    while (!signal?.aborted) {
      try {
        const claimed = await this.processNext();
        consecutiveFailures = 0;
        if (!claimed) {
          await this.dependencies.sleep(this.pollIntervalMs);
        }
      } catch (error) {
        consecutiveFailures += 1;
        this.dependencies.logger.error('[RecommendationWorker] Queue polling failed.', queuePollingLogDetails(error));
        await this.dependencies.sleep(queuePollingRetryDelay(this.pollIntervalMs, consecutiveFailures));
      }
    }
  }

  async processNext(): Promise<boolean> {
    const { data, error } = await this.client.rpc('claim_recommendation_generation_job');
    if (error) {
      throw new QueuePollingError('Unable to claim a recommendation job.', error);
    }
    if (!Array.isArray(data) || data.length === 0) {
      return false;
    }

    await this.processJob(parseJob(data[0]));
    return true;
  }

  private async loadCandidate(userId: string): Promise<CandidateData> {
    const { data: profile, error } = await this.client
      .from('profiles')
      .select('preferences, reviewed_profile')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new RecommendationProcessingError('profile_load_failed');
    }
    if (!profile) {
      throw new RecommendationProcessingError('profile_not_found');
    }

    const candidate = candidateFromProfile(profile);
    if (!candidate) {
      throw new RecommendationProcessingError('profile_invalid');
    }
    return candidate;
  }

  private async generateRecommendations(
    candidate: CandidateData,
    job: RecommendationJob,
  ): Promise<GeneratedRecommendations> {
    if (!canGenerate(candidate)) {
      return { recommendations: [], failedSources: [], removeStale: true };
    }

    const { jobs, failures, successfulSources } = await this.dependencies.fetchJobs(indiaCriteria(candidate));
    if (!successfulSources.length) {
      throw new RecommendationProcessingError('all_job_sources_failed');
    }

    const result = this.dependencies.buildRecommendations(candidate, jobs);
    const recommendations = result.recommendations;
    const eligibleBeforeScoreThreshold = [...result.sourceEligible.values()]
      .reduce((total, count) => total + count, 0);
    this.dependencies.logger.info('[RecommendationWorker] Match diagnostics.', {
      jobId: job.job_id,
      jobsFetched: jobs.length,
      locationRejected: result.diagnostics.locationRejected,
      locationEligible: result.diagnostics.locationEligible,
      workModeRejected: result.diagnostics.workModeRejected,
      workModeEligible: result.diagnostics.workModeEligible,
      roleDomainRejected: result.diagnostics.roleDomainRejected,
      experienceRejected: result.diagnostics.experienceRejected,
      eligibleBeforeScoreThreshold,
      scoreThresholdPassed: result.scoredRecommendationCount,
      recommendationCount: recommendations.length,
    });

    return {
      recommendations,
      failedSources: failures,
      removeStale: failures.length === 0,
    };
  }

  private async processJob(job: RecommendationJob) {
    try {
      let candidate = await this.loadCandidate(job.user_id);
      let generated = await this.generateRecommendations(candidate, job);
      const latestCandidate = await this.loadCandidate(job.user_id);

      if (!sameCandidate(candidate, latestCandidate)) {
        candidate = latestCandidate;
        generated = await this.generateRecommendations(candidate, job);
        const verifiedCandidate = await this.loadCandidate(job.user_id);
        if (!sameCandidate(candidate, verifiedCandidate)) {
          throw new RecommendationProcessingError('profile_changed_during_generation');
        }
      }

      const { error: completionError } = await this.client.rpc(
        'complete_recommendation_generation_job',
        {
          p_job_id: job.job_id,
          p_locked_at: job.locked_at,
          p_recommendations: generated.recommendations.map(recommendationPayload),
          p_remove_stale: generated.removeStale,
          p_failed_sources: generated.failedSources,
        },
      );
      if (completionError) {
        throw new RecommendationProcessingError('recommendation_save_failed');
      }

      this.dependencies.logger.info('[RecommendationWorker] Generation completed.', {
        jobId: job.job_id,
        recommendationCount: generated.recommendations.length,
        failedSourceCount: generated.failedSources.length,
      });
    } catch (error) {
      const errorCode = error instanceof RecommendationProcessingError
        ? error.code
        : 'recommendation_generation_failed';
      const retryDelaySeconds = Math.min(3600, 15 * (2 ** Math.max(0, job.attempt_count - 1)));
      const { data: nextStatus, error: failureError } = await this.client.rpc(
        'fail_recommendation_generation_job',
        {
          p_job_id: job.job_id,
          p_locked_at: job.locked_at,
          p_error_code: errorCode,
          p_retry_delay_seconds: retryDelaySeconds,
          p_max_attempts: maxAttempts,
        },
      );

      if (failureError) {
        this.dependencies.logger.error('[RecommendationWorker] Could not record generation failure.', {
          jobId: job.job_id,
          errorCode: 'failure_state_update_failed',
        });
        throw new Error('Unable to record the recommendation failure.');
      }

      this.dependencies.logger.warn('[RecommendationWorker] Generation failed.', {
        jobId: job.job_id,
        errorCode,
        nextStatus,
      });
    }
  }
}
