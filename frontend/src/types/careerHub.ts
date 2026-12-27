export type CareerHubSection =
  | 'interview'
  | 'applications'
  | 'portfolio'
  | 'mentorship'
  | 'analytics'
  | 'achievements'
  | 'community'
  | 'planner';

export type CareerHubRecord = {
  section: CareerHubSection;
  itemId: string;
  data: Record<string, unknown>;
  updatedAt: string;
};

