import { createClient } from '@supabase/supabase-js';
import { RecommendationProcessingWorker } from './recommendationWorker';
import { ResumeProcessingWorker } from './resumeWorker';
import { LearningProcessingWorker } from './learningWorker';

const supabaseRequestTimeoutMs = 120_000;

const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeoutSignal = AbortSignal.timeout(supabaseRequestTimeoutMs);
  const signal = init?.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  return globalThis.fetch(input, { ...init, signal });
};

function requiredEnvironmentValue(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

async function main() {
  const supabase = createClient(
    requiredEnvironmentValue('SUPABASE_URL'),
    requiredEnvironmentValue('SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: fetchWithTimeout,
      },
    },
  );
  const worker = new ResumeProcessingWorker(
    supabase,
    requiredEnvironmentValue('OPENROUTER_API_KEY'),
  );
  const recommendationWorker = new RecommendationProcessingWorker(supabase);
  const learningWorker = new LearningProcessingWorker(supabase);
  const heartbeat = setInterval(() => {
    console.info('[CareerNovaWorker] Process is running; polling resume, recommendation, and learning queues.');
  }, 30_000);
  heartbeat.unref();

  console.info('[CareerNovaWorker] Started. Polling resume, recommendation, and learning queues; idle is normal.');
  try {
    await Promise.all([
      worker.run(),
      recommendationWorker.run(),
      learningWorker.run(),
    ]);
  } finally {
    clearInterval(heartbeat);
  }
}

void main().catch(() => {
  console.error('[ResumeWorker] Startup failed. Check server-side configuration.');
  process.exitCode = 1;
});
