import { getSupabaseClient } from '../config/supabase';
import type {
  LearningAssistantResponse,
  PersonalizedLearningPlan,
} from '../types/learning';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeResource(value: unknown): LearningAssistantResponse['resources'][number] | null {
  if (!isRecord(value)) return null;
  if (typeof value.title !== 'string'
    || typeof value.platform !== 'string'
    || typeof value.url !== 'string'
    || typeof value.skill !== 'string'
    || typeof value.description !== 'string') return null;
  if (!['video', 'reading', 'audio', 'interactive', 'course'].includes(String(value.type))) return null;
  if (!['beginner', 'intermediate', 'advanced'].includes(String(value.difficulty))) return null;
  return {
    title: value.title,
    platform: value.platform,
    url: value.url,
    type: value.type as 'video' | 'reading' | 'audio' | 'interactive' | 'course',
    skill: value.skill,
    difficulty: value.difficulty as 'beginner' | 'intermediate' | 'advanced',
    language: typeof value.language === 'string' ? value.language : 'English',
    isFree: true,
    description: value.description,
    estimatedMinutes: typeof value.estimatedMinutes === 'number' ? value.estimatedMinutes : 30,
    verified: true,
  };
}

export async function getLearningPlan(userId: string): Promise<PersonalizedLearningPlan | null> {
  const { data, error } = await getSupabaseClient()
    .from('learning_plans')
    .select('plan')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error('Unable to load your learning plan.');
  if (!isRecord(data?.plan)) return null;
  return data.plan as unknown as PersonalizedLearningPlan;
}

export async function requestLearningPlanGeneration(): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('request_learning_plan_generation');
  if (error) throw new Error('Unable to start learning plan generation.');
  if (typeof data !== 'string' || !data) throw new Error('Learning plan generation was not queued.');
  return data;
}

export async function getLearningPlanStatus(userId: string): Promise<'queued' | 'processing' | 'completed' | 'failed' | null> {
  const { data, error } = await getSupabaseClient()
    .from('processing_jobs')
    .select('status')
    .eq('user_id', userId)
    .eq('job_type', 'learning_generation')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('Unable to load learning plan status.');
  if (!isRecord(data)) return null;
  if (['queued', 'processing', 'completed', 'failed'].includes(String(data.status))) {
    return data.status as 'queued' | 'processing' | 'completed' | 'failed';
  }
  return null;
}

export async function askLearningAssistant(question: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('ask_learning_assistant', { p_question: question });
  if (error) throw new Error(error.message || 'Unable to start the learning assistant.');
  if (typeof data !== 'string' || !data) throw new Error('The assistant question was not queued.');
  return data;
}

export async function getAssistantResponse(jobId: string): Promise<{ status: 'queued' | 'processing' | 'completed' | 'failed'; response: LearningAssistantResponse | null }> {
  const { data, error } = await getSupabaseClient()
    .from('processing_jobs')
    .select('status, result')
    .eq('id', jobId)
    .maybeSingle();
  if (error) throw new Error('Unable to load the assistant response.');
  if (!isRecord(data)) return { status: 'queued', response: null };
  const status = ['queued', 'processing', 'completed', 'failed'].includes(String(data.status))
    ? data.status as 'queued' | 'processing' | 'completed' | 'failed'
    : 'queued';
  if (status !== 'completed' || !isRecord(data.result)) return { status, response: null };

  const resources = Array.isArray(data.result.resources)
    ? data.result.resources.map(normalizeResource).filter((item): item is LearningAssistantResponse['resources'][number] => item !== null)
    : [];
  return {
    status,
    response: {
      answer: typeof data.result.answer === 'string' ? data.result.answer : 'I could not prepare a focused answer.',
      mode: ['READ', 'WATCH', 'LISTEN', 'PRACTISE'].includes(String(data.result.mode))
        ? data.result.mode as LearningAssistantResponse['mode']
        : 'READ',
      resources,
      suggestedNextStep: typeof data.result.suggestedNextStep === 'string'
        ? data.result.suggestedNextStep
        : 'Choose one next learning task.',
    },
  };
}
