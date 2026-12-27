export type LearningResource = {
  title: string;
  platform: string;
  url: string;
  type: 'video' | 'reading' | 'audio' | 'interactive' | 'course';
  skill: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  language: string;
  isFree: true;
  description: string;
  estimatedMinutes: number;
  verified: true;
};

export type SkillIntelligence = {
  name: string;
  category: string;
  proficiency: 'acquired' | 'partial' | 'missing';
  confidence: number;
  evidence: string[];
  priority: 'high' | 'medium' | 'low';
};

export type GapAnalysis = {
  skills: SkillIntelligence[];
  acquired: number;
  partial: number;
  missing: number;
  readiness: number;
};

export type LearningModule = {
  skill: string;
  reason: string;
  targetProficiency: 'foundations' | 'working' | 'advanced';
  objectives: string[];
  topics: string[];
  prerequisites: string[];
  exercises: string[];
  miniProject: string;
  durationHours: number;
  resources: LearningResource[];
  completionCriteria: string;
  assessment: string;
};

export type LearningPhase = {
  name: 'Foundation' | 'Intermediate' | 'Advanced' | 'Job-ready application';
  durationWeeks: number;
  modules: LearningModule[];
};

export type PersonalizedLearningPlan = {
  targetRole: string;
  dailyHours: number;
  pace: 'steady' | 'focused';
  progressFingerprint: string;
  generatedAt: string;
  gapAnalysis: GapAnalysis;
  phases: LearningPhase[];
};

export type LearningAssistantResponse = {
  answer: string;
  mode: 'READ' | 'WATCH' | 'LISTEN' | 'PRACTISE';
  resources: LearningResource[];
  suggestedNextStep: string;
};
