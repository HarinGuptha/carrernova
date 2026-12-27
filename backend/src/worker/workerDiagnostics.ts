type SafeDatabaseErrorDetails = {
  databaseErrorCode?: string;
  httpStatus?: number;
  errorName?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function safeDatabaseErrorDetails(error: unknown): SafeDatabaseErrorDetails {
  if (!isRecord(error)) return {};
  const details: SafeDatabaseErrorDetails = {};
  if (typeof error.code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(error.code)) {
    details.databaseErrorCode = error.code;
  }
  if (typeof error.status === 'number' && Number.isInteger(error.status)) {
    details.httpStatus = error.status;
  }
  if (typeof error.name === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(error.name)) {
    details.errorName = error.name;
  }
  return details;
}

export class QueuePollingError extends Error {
  readonly safeDetails: SafeDatabaseErrorDetails;

  constructor(message: string, cause: unknown) {
    super(message);
    this.name = 'QueuePollingError';
    this.safeDetails = safeDatabaseErrorDetails(cause);
  }
}

export function queuePollingLogDetails(error: unknown) {
  return error instanceof QueuePollingError
    ? { errorCode: 'queue_poll_failed', ...error.safeDetails }
    : { errorCode: 'queue_poll_failed' };
}

export function queuePollingRetryDelay(pollIntervalMs: number, consecutiveFailures: number) {
  const multiplier = 2 ** Math.min(Math.max(0, consecutiveFailures - 1), 5);
  return Math.min(60_000, pollIntervalMs * multiplier);
}
