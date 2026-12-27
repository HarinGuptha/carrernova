import type { SupabaseClient } from '@supabase/supabase-js';
import {
  answerLearningAssistant,
  generateLearningPlan,
  type CandidateInput,
  type PersonalizedLearningPlan,
} from '../services/learningIntelligence';
import {
  QueuePollingError,
  queuePollingLogDetails,
  queuePollingRetryDelay,
  safeDatabaseErrorDetails,
} from './workerDiagnostics';

type LearningJob = {
  job_id: string;
  user_id: string;
  job_type: 'learning_generation' | 'learning_assistant';
  payload: Record<string, unknown>;
  attempt_count: number;
  locked_at: string;
};

type WorkerDependencies = {
  sleep: (milliseconds: number) => Promise<void>;
  logger: Pick<Console, 'info' | 'warn' | 'error'>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function parseLearningJob(value: unknown): LearningJob | null {
  if (!isRecord(value)
    || typeof value.job_id !== 'string'
    || typeof value.user_id !== 'string'
    || (value.job_type !== 'learning_generation' && value.job_type !== 'learning_assistant')
    || !isRecord(value.payload)
    || typeof value.attempt_count !== 'number'
    || !Number.isSafeInteger(value.attempt_count)
    || typeof value.locked_at !== 'string') {
    return null;
  }
  return {
    job_id: value.job_id,
    user_id: value.user_id,
    job_type: value.job_type,
    payload: value.payload,
    attempt_count: value.attempt_count,
    locked_at: value.locked_at,
  };
}

class LearningProcessingError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'LearningProcessingError';
  }
}

export class LearningProcessingWorker {
  private readonly dependencies: WorkerDependencies;
  private readonly pollIntervalMs: number;

  constructor(
    private readonly client: SupabaseClient,
    options: Partial<WorkerDependencies & { pollIntervalMs: number }> = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 3000;
    this.dependencies = {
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
        if (!claimed) await this.dependencies.sleep(this.pollIntervalMs);
      } catch (error) {
        consecutiveFailures += 1;
        this.dependencies.logger.error('[LearningWorker] Queue polling failed.', queuePollingLogDetails(error));
        await this.dependencies.sleep(queuePollingRetryDelay(this.pollIntervalMs, consecutiveFailures));
      }
    }
  }

  async processNext(): Promise<boolean> {
    const { data, error } = await this.client.rpc('claim_learning_jobs');
    if (error) throw new QueuePollingError('Unable to claim learning job.', error);
    if (!Array.isArray(data) || data.length === 0) return false;

    const job = parseLearningJob(data[0]);
    if (!job) throw new Error('Learning queue returned incomplete job data.');
    this.dependencies.logger.info('[LearningWorker] Claimed learning job.', {
      jobId: job.job_id,
      jobType: job.job_type,
      attempt: job.attempt_count,
    });
    await this.processJob(job);
    return true;
  }

  private async loadCandidate(userId: string): Promise<CandidateInput> {
    const [profileResult, recommendationResult] = await Promise.all([
      this.client
        .from('profiles')
        .select('preferences, reviewed_profile')
        .eq('id', userId)
        .maybeSingle(),
      this.client
        .from('job_recommendations')
        .select('job_snapshot, matched_skills, missing_skills')
        .eq('user_id', userId)
        .order('generated_at', { ascending: false })
        .limit(20),
    ]);

    if (profileResult.error || recommendationResult.error) {
      throw new LearningProcessingError('learning_candidate_load_failed');
    }

    const profileRow: Record<string, unknown> = isRecord(profileResult.data) ? profileResult.data : {};
    const reviewed = isRecord(profileRow.reviewed_profile) ? profileRow.reviewed_profile : {};
    const preferences = isRecord(profileRow.preferences) ? profileRow.preferences : {};
    const recommendations = (recommendationResult.data ?? []).flatMap((row) => {
      if (!isRecord(row)) return [];
      const snapshot = isRecord(row.job_snapshot) ? row.job_snapshot : {};
      return [{
        title: typeof snapshot.title === 'string' ? snapshot.title : undefined,
        requiredSkills: stringList(snapshot.requiredSkills),
        missingSkills: stringList(row.missing_skills),
        matchedSkills: stringList(row.matched_skills),
      }];
    });

    return {
      profile: {
        skills: stringList(reviewed.skills),
        education: stringList(reviewed.education),
        experience: stringList(reviewed.experience),
        projects: stringList(reviewed.projects),
        certifications: stringList(reviewed.certifications),
        headline: typeof reviewed.headline === 'string' ? reviewed.headline : undefined,
      },
      preferences: {
        targetRole: typeof preferences.targetRole === 'string' ? preferences.targetRole : undefined,
        domain: typeof preferences.domain === 'string' ? preferences.domain : undefined,
      },
      recommendations,
    };
  }

  private async processJob(job: LearningJob) {
    if (job.attempt_count > 5) {
      await this.markFailed(job, 'max_attempts_exceeded');
      return;
    }

    try {
      const candidate = await this.loadCandidate(job.user_id);
      if (job.job_type === 'learning_generation') {
        const plan = generateLearningPlan(candidate, 2);
        const { error: planError } = await this.client
          .from('learning_plans')
          .upsert({
            user_id: job.user_id,
            plan,
            fingerprint: plan.progressFingerprint,
            generated_at: plan.generatedAt,
          }, { onConflict: 'user_id' });
        if (planError) throw new LearningProcessingError('learning_plan_persist_failed');
        await this.complete(job, { generated: true, fingerprint: plan.progressFingerprint });
        return;
      }

      const question = typeof job.payload.question === 'string' ? job.payload.question : '';
      const { data: planRow, error: planLoadError } = await this.client
        .from('learning_plans')
        .select('plan')
        .eq('user_id', job.user_id)
        .maybeSingle();
      if (planLoadError) throw new LearningProcessingError('learning_plan_load_failed');
      const plan = isRecord(planRow?.plan) ? planRow.plan as unknown as PersonalizedLearningPlan : generateLearningPlan(candidate, 2);
      const response = answerLearningAssistant(question, candidate, plan);
      await this.complete(job, response);
    } catch (error) {
      const errorCode = error instanceof LearningProcessingError ? error.code : 'learning_job_failed';
      this.dependencies.logger.warn('[LearningWorker] Learning job failed.', {
        jobId: job.job_id,
        jobType: job.job_type,
        errorCode,
      });
      await this.markFailed(job, errorCode);
    }
  }

  private async complete(job: LearningJob, result: Record<string, unknown>) {
    const { error } = await this.client.rpc('complete_learning_job', {
      p_job_id: job.job_id,
      p_result: result,
    });
    if (error) throw new LearningProcessingError('learning_job_completion_failed');
    this.dependencies.logger.info('[LearningWorker] Learning job completed.', {
      jobId: job.job_id,
      jobType: job.job_type,
    });
  }

  private async markFailed(job: LearningJob, errorCode: string) {
    const { error } = await this.client.rpc('fail_learning_job', {
      p_job_id: job.job_id,
      p_error_code: errorCode,
    });
    if (error) {
      this.dependencies.logger.error('[LearningWorker] Could not record learning job failure.', {
        jobId: job.job_id,
        errorCode: 'failure_state_update_failed',
        ...safeDatabaseErrorDetails(error),
      });
    }
  }
}
