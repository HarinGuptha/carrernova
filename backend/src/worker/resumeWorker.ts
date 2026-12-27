import type { SupabaseClient } from '@supabase/supabase-js';
import {
  classifyAndExtractResume,
  hasMeaningfulExtraction,
  ResumeAiProcessingError,
  validateDocumentText,
} from '../services/aiResume';
import {
  extractResumeProfile,
  extractResumeText,
  type ExtractedProfile,
} from '../services/resumeParser';
import {
  QueuePollingError,
  queuePollingLogDetails,
  queuePollingRetryDelay,
} from './workerDiagnostics';

const resumeBucket = 'resumes';
const maxResumeBytes = 10 * 1024 * 1024;
const maxAttempts = 5;

type ResumeJob = {
  job_id: string;
  user_id: string;
  resume_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  storage_path: string;
  attempt_count: number;
  locked_at: string;
};

type WorkerDependencies = {
  extractResumeText: typeof extractResumeText;
  validateDocumentText: typeof validateDocumentText;
  classifyAndExtractResume: typeof classifyAndExtractResume;
  hasMeaningfulExtraction: typeof hasMeaningfulExtraction;
  sleep: (milliseconds: number) => Promise<void>;
  logger: Pick<Console, 'info' | 'warn' | 'error'>;
};

type WorkerOptions = Partial<WorkerDependencies> & {
  pollIntervalMs?: number;
};

class ResumeProcessingError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ResumeProcessingError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function safeDatabaseErrorCode(error: unknown) {
  if (
    isRecord(error)
    && typeof error.code === 'string'
    && /^[A-Za-z0-9_]{1,32}$/.test(error.code)
  ) {
    return error.code;
  }
  return 'unknown';
}

function parseResumeJob(value: unknown): ResumeJob {
  if (!isRecord(value)) {
    throw new Error('The resume queue returned invalid job data.');
  }

  const sizeBytes = value.size_bytes;
  if (
    typeof value.job_id !== 'string'
    || typeof value.user_id !== 'string'
    || typeof value.resume_id !== 'string'
    || typeof value.file_name !== 'string'
    || typeof value.mime_type !== 'string'
    || !(sizeBytes === null || (typeof sizeBytes === 'number' && Number.isSafeInteger(sizeBytes)))
    || typeof value.storage_path !== 'string'
    || typeof value.attempt_count !== 'number'
    || !Number.isSafeInteger(value.attempt_count)
    || typeof value.locked_at !== 'string'
    || !Number.isFinite(Date.parse(value.locked_at))
  ) {
    throw new Error('The resume queue returned incomplete job data.');
  }

  return {
    job_id: value.job_id,
    user_id: value.user_id,
    resume_id: value.resume_id,
    file_name: value.file_name,
    mime_type: value.mime_type,
    size_bytes: sizeBytes,
    storage_path: value.storage_path,
    attempt_count: value.attempt_count,
    locked_at: value.locked_at,
  };
}

function validationIssue(job: ResumeJob, actualSize?: number): string | null {
  const extension = job.file_name.toLowerCase().split('.').pop();
  const supportedType = (extension === 'pdf' && job.mime_type === 'application/pdf')
    || (
      extension === 'docx'
      && job.mime_type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  const pathMatchesOwner = hasOwnedStoragePath(job);

  if (!supportedType || !pathMatchesOwner) {
    return 'Resume metadata does not match an allowed private file.';
  }
  if (actualSize !== undefined && actualSize === 0) {
    return 'The uploaded file is empty.';
  }
  if (actualSize !== undefined && actualSize > maxResumeBytes) {
    return 'Resume files must be 10 MiB or smaller.';
  }
  if (actualSize !== undefined && job.size_bytes !== null && actualSize !== job.size_bytes) {
    return 'The uploaded file size does not match its saved metadata.';
  }
  if (job.size_bytes !== null && (job.size_bytes <= 0 || job.size_bytes > maxResumeBytes)) {
    return 'Resume files must be non-empty and 10 MiB or smaller.';
  }
  return null;
}

function hasOwnedStoragePath(job: ResumeJob) {
  const pathParts = job.storage_path.split('/');
  return pathParts.length === 4
    && pathParts[0] === job.user_id
    && pathParts[1] === 'resumes'
    && pathParts[2] === job.resume_id
    && Boolean(pathParts[3])
    && pathParts[3] !== '.'
    && pathParts[3] !== '..';
}

function asBuffer(bytes: ArrayBuffer) {
  return Buffer.from(bytes);
}

export class ResumeProcessingWorker {
  private readonly dependencies: WorkerDependencies;
  private readonly pollIntervalMs: number;

  constructor(
    private readonly client: SupabaseClient,
    private readonly openRouterApiKey: string,
    options: WorkerOptions = {},
  ) {
    if (!openRouterApiKey.trim()) {
      throw new Error('OPENROUTER_API_KEY is required for resume processing.');
    }

    this.pollIntervalMs = options.pollIntervalMs ?? 3000;
    this.dependencies = {
      extractResumeText: options.extractResumeText ?? extractResumeText,
      validateDocumentText: options.validateDocumentText ?? validateDocumentText,
      classifyAndExtractResume: options.classifyAndExtractResume ?? classifyAndExtractResume,
      hasMeaningfulExtraction: options.hasMeaningfulExtraction ?? hasMeaningfulExtraction,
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
        this.dependencies.logger.error('[ResumeWorker] Queue polling failed.', queuePollingLogDetails(error));
        await this.dependencies.sleep(queuePollingRetryDelay(this.pollIntervalMs, consecutiveFailures));
      }
    }
  }

  async processNext(): Promise<boolean> {
    const { data, error } = await this.client.rpc('claim_resume_processing_job');
    if (error) {
      throw new QueuePollingError('Unable to claim a resume processing job.', error);
    }
    if (!Array.isArray(data) || data.length === 0) {
      return false;
    }

    const job = parseResumeJob(data[0]);
    this.dependencies.logger.info('[ResumeWorker] Claimed resume job.', {
      jobId: job.job_id,
      attempt: job.attempt_count,
    });
    await this.processJob(job);
    return true;
  }

  private async processJob(job: ResumeJob) {
    try {
      const metadataIssue = validationIssue(job);
      if (metadataIssue) {
        await this.markInvalid(job, metadataIssue);
        return;
      }

      this.dependencies.logger.info('[ResumeWorker] Downloading private resume.', {
        jobId: job.job_id,
      });
      const { data: file, error: downloadError } = await this.client.storage
        .from(resumeBucket)
        .download(job.storage_path);
      if (downloadError || !file) {
        throw new ResumeProcessingError('storage_download_failed');
      }

      const buffer = asBuffer(await file.arrayBuffer());
      this.dependencies.logger.info('[ResumeWorker] Private resume downloaded.', {
        jobId: job.job_id,
        bytes: buffer.byteLength,
      });
      const fileIssue = validationIssue(job, buffer.byteLength);
      if (fileIssue) {
        await this.markInvalid(job, fileIssue);
        return;
      }

      let text: string;
      try {
        this.dependencies.logger.info('[ResumeWorker] Extracting document text.', {
          jobId: job.job_id,
        });
        text = await this.dependencies.extractResumeText(buffer, job.mime_type);
      } catch {
        await this.markInvalid(job, 'The document could not be read as a valid PDF or DOCX file.');
        return;
      }
      this.dependencies.logger.info('[ResumeWorker] Document text extracted.', {
        jobId: job.job_id,
        textCharacters: text.length,
      });

      const textValidation = this.dependencies.validateDocumentText(text);
      if (!textValidation.isReadable || !textValidation.hasCareerSignals) {
        await this.markInvalid(job, 'The file did not contain enough readable career information.');
        return;
      }

      let extractedProfile: ExtractedProfile;
      try {
        this.dependencies.logger.info('[ResumeWorker] Starting AI extraction.', {
          jobId: job.job_id,
        });
        const aiResult = await this.dependencies.classifyAndExtractResume(text, this.openRouterApiKey);
        if (!aiResult.validation.isResume || !this.dependencies.hasMeaningfulExtraction(aiResult.extraction)) {
          throw new ResumeAiProcessingError('openrouter_unusable_extraction');
        }
        extractedProfile = aiResult.extraction;
      } catch (error) {
        if (!(error instanceof ResumeAiProcessingError)) {
          throw error;
        }

        const localProfile = extractResumeProfile(text);
        if (!this.dependencies.hasMeaningfulExtraction(localProfile)) {
          throw error;
        }

        extractedProfile = {
          ...localProfile,
          fullName: '',
          headline: '',
          extractionSource: 'local_fallback',
        };
        this.dependencies.logger.warn('[ResumeWorker] AI extraction unavailable; using local extraction.', {
          jobId: job.job_id,
          errorCode: error.code,
        });
      }

      await this.complete(job, 'ready', extractedProfile, null);
      this.dependencies.logger.info('[ResumeWorker] Resume processing completed.', {
        jobId: job.job_id,
        extractionSource: extractedProfile.extractionSource ?? 'ai',
      });
    } catch (error) {
      const errorCode = error instanceof ResumeProcessingError
        ? error.code
        : error instanceof ResumeAiProcessingError
          ? error.code
        : 'resume_processing_failed';
      const retryDelaySeconds = Math.min(3600, 15 * (2 ** Math.max(0, job.attempt_count - 1)));
      const { data: nextStatus, error: failureError } = await this.client.rpc(
        'fail_resume_processing_job',
        {
          p_job_id: job.job_id,
          p_locked_at: job.locked_at,
          p_error_code: errorCode,
          p_retry_delay_seconds: retryDelaySeconds,
          p_max_attempts: maxAttempts,
        },
      );

      if (failureError) {
        this.dependencies.logger.error('[ResumeWorker] Could not record processing failure.', {
          jobId: job.job_id,
          errorCode: 'failure_state_update_failed',
          databaseErrorCode: safeDatabaseErrorCode(failureError),
        });
        throw new Error('Unable to record the resume processing failure.');
      }

      this.dependencies.logger.warn('[ResumeWorker] Resume processing did not complete.', {
        jobId: job.job_id,
        errorCode,
        ...(error instanceof ResumeAiProcessingError ? error.details : {}),
        nextStatus,
      });
    }
  }

  private async complete(
    job: ResumeJob,
    status: 'ready' | 'invalid',
    extractedProfile: ExtractedProfile | null,
    validationMessage: string | null,
  ) {
    const { error } = await this.client.rpc('complete_resume_processing', {
      p_job_id: job.job_id,
      p_locked_at: job.locked_at,
      p_extraction_status: status,
      p_extracted_profile: extractedProfile,
      p_validation_message: validationMessage,
    });
    if (error) {
      throw new ResumeProcessingError('resume_result_update_failed');
    }
  }

  private async markInvalid(job: ResumeJob, validationMessage: string) {
    await this.complete(job, 'invalid', null, validationMessage);
    if (!hasOwnedStoragePath(job)) {
      return;
    }

    try {
      const { error } = await this.client.storage
        .from(resumeBucket)
        .remove([job.storage_path]);
      if (error) {
        this.dependencies.logger.warn('[ResumeWorker] Invalid private object cleanup failed.', {
          jobId: job.job_id,
          errorCode: 'invalid_object_cleanup_failed',
        });
      }
    } catch {
      this.dependencies.logger.warn('[ResumeWorker] Invalid private object cleanup failed.', {
        jobId: job.job_id,
        errorCode: 'invalid_object_cleanup_failed',
      });
    }
  }
}
