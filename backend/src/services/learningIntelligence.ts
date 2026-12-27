export type LearningMode = 'READ' | 'WATCH' | 'LISTEN' | 'PRACTISE';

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

export type CandidateInput = {
  profile?: {
    skills?: string[];
    education?: string[];
    experience?: string[];
    projects?: string[];
    certifications?: string[];
    headline?: string;
  };
  preferences?: {
    targetRole?: string;
    domain?: string;
  };
  recommendations?: Array<{
    title?: string;
    requiredSkills?: string[];
    missingSkills?: string[];
    matchedSkills?: string[];
  }>;
};

const skillAliases: Array<[RegExp, string, string]> = [
  [/^(js|javascript)$/i, 'JavaScript', 'Programming languages'],
  [/^(ts|typescript)$/i, 'TypeScript', 'Programming languages'],
  [/^node(\.js)?$/i, 'Node.js', 'Backend development'],
  [/^(react native|reactnative|expo)$/i, 'React Native', 'Mobile development'],
  [/^react$/i, 'React', 'Frontend development'],
  [/^python$/i, 'Python', 'Programming languages'],
  [/^java$/i, 'Java', 'Programming languages'],
  [/^sql$/i, 'SQL', 'Databases'],
  [/^(postgres|postgresql)$/i, 'PostgreSQL', 'Databases'],
  [/^aws$/i, 'AWS', 'Cloud and DevOps'],
  [/^docker$/i, 'Docker', 'Cloud and DevOps'],
  [/^git(hub)?$/i, 'Git', 'Software engineering tools'],
  [/^(ml|machine learning)$/i, 'Machine Learning', 'AI and machine learning'],
];

const resourceCatalog: Record<string, LearningResource[]> = {
  default: [
    {
      title: 'Git and GitHub Crash Course',
      platform: 'freeCodeCamp',
      url: 'https://www.youtube.com/watch?v=RGOj5yH7evk',
      type: 'video',
      skill: 'Git',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'A complete introduction to version control and GitHub.',
      estimatedMinutes: 70,
      verified: true,
    },
  ],
  JavaScript: [
    {
      title: 'JavaScript Algorithms and Data Structures',
      platform: 'freeCodeCamp',
      url: 'https://www.freecodecamp.org/learn/javascript-algorithms-and-data-structures-v9/',
      type: 'course',
      skill: 'JavaScript',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'Free hands-on JavaScript and algorithm curriculum.',
      estimatedMinutes: 1800,
      verified: true,
    },
  ],
  Python: [
    {
      title: 'Python for Everybody',
      platform: 'University of Michigan',
      url: 'https://www.py4e.com/',
      type: 'course',
      skill: 'Python',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'Free Python course materials and exercises.',
      estimatedMinutes: 1200,
      verified: true,
    },
  ],
  Java: [
    {
      title: 'Java Tutorial for Complete Beginners',
      platform: 'YouTube',
      url: 'https://www.youtube.com/watch?v=grEKMHGYyns',
      type: 'video',
      skill: 'Java',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'A complete beginner-friendly Java course.',
      estimatedMinutes: 900,
      verified: true,
    },
  ],
  SQL: [
    {
      title: 'SQLBolt',
      platform: 'SQLBolt',
      url: 'https://sqlbolt.com/',
      type: 'interactive',
      skill: 'SQL',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'Interactive SQL lessons and exercises.',
      estimatedMinutes: 240,
      verified: true,
    },
  ],
  'React Native': [
    {
      title: 'Expo and EAS Documentation',
      platform: 'Expo',
      url: 'https://docs.expo.dev/',
      type: 'reading',
      skill: 'React Native',
      difficulty: 'intermediate',
      language: 'English',
      isFree: true,
      description: 'Official Expo, React Native, and EAS documentation.',
      estimatedMinutes: 360,
      verified: true,
    },
  ],
  Docker: [
    {
      title: 'Docker Getting Started',
      platform: 'Docker',
      url: 'https://docs.docker.com/get-started/',
      type: 'reading',
      skill: 'Docker',
      difficulty: 'beginner',
      language: 'English',
      isFree: true,
      description: 'Official Docker concepts and hands-on tutorial.',
      estimatedMinutes: 180,
      verified: true,
    },
  ],
  'Data Structures and Algorithms': [
    {
      title: 'NeetCode RoadMap',
      platform: 'NeetCode',
      url: 'https://neetcode.io/roadmap',
      type: 'interactive',
      skill: 'Data Structures and Algorithms',
      difficulty: 'intermediate',
      language: 'English',
      isFree: true,
      description: 'Free structured DSA roadmap and topic exercises.',
      estimatedMinutes: 1800,
      verified: true,
    },
  ],
};

function normalizeSkill(value: string): { name: string; category: string } {
  const cleaned = value.trim();
  for (const [pattern, name, category] of skillAliases) {
    if (pattern.test(cleaned)) return { name, category };
  }
  return { name: cleaned, category: 'Software engineering' };
}

function uniqueSkills(values: string[]) {
  const map = new Map<string, { name: string; category: string }>();
  for (const value of values) {
    if (!value?.trim()) continue;
    const normalized = normalizeSkill(value);
    map.set(normalized.name.toLowerCase(), normalized);
  }
  return [...map.values()];
}

function evidenceFor(skill: string, candidate: CandidateInput) {
  const evidence: string[] = [];
  const lower = skill.toLowerCase();
  const profile = candidate.profile;
  for (const item of profile?.projects ?? []) {
    if (item.toLowerCase().includes(lower)) evidence.push(`Project evidence: ${item}`);
  }
  for (const item of profile?.experience ?? []) {
    if (item.toLowerCase().includes(lower)) evidence.push(`Experience evidence: ${item}`);
  }
  for (const item of profile?.skills ?? []) {
    if (normalizeSkill(item).name.toLowerCase() === lower) evidence.push(`Listed in reviewed resume skills`);
  }
  return evidence;
}

export function extractSkillIntelligence(candidate: CandidateInput): SkillIntelligence[] {
  const values = [
    ...(candidate.profile?.skills ?? []),
    ...(candidate.profile?.projects ?? []),
    ...(candidate.profile?.experience ?? []),
  ];
  const observed = uniqueSkills(values);
  return observed.map((skill) => {
    const evidence = evidenceFor(skill.name, candidate);
    const projectOrExperience = evidence.some((item) => item.startsWith('Project') || item.startsWith('Experience'));
    const proficiency = projectOrExperience ? 'acquired' : evidence.length ? 'partial' : 'missing';
    return {
      name: skill.name,
      category: skill.category,
      proficiency,
      confidence: projectOrExperience ? 0.85 : evidence.length ? 0.65 : 0.4,
      evidence,
      priority: 'medium',
    };
  });
}

export function analyzeSkillGaps(candidate: CandidateInput): GapAnalysis {
  const existing = extractSkillIntelligence(candidate);
  const existingMap = new Map(existing.map((skill) => [skill.name.toLowerCase(), skill]));
  const targetSkills: Array<{ name: string; frequency: number }> = [];

  for (const recommendation of candidate.recommendations ?? []) {
    for (const rawSkill of [
      ...(recommendation.requiredSkills ?? []),
      ...(recommendation.missingSkills ?? []),
    ]) {
      const normalized = normalizeSkill(rawSkill).name;
      const current = targetSkills.find((item) => item.name.toLowerCase() === normalized.toLowerCase());
      if (current) current.frequency += 1;
      else targetSkills.push({ name: normalized, frequency: 1 });
    }
  }

  const targetRole = candidate.preferences?.targetRole?.trim();
  if (targetRole) {
    const roleSkills: Record<string, string[]> = {
      'software engineer': ['Data Structures and Algorithms', 'Git', 'SQL', 'Java', 'System Design'],
      'frontend developer': ['JavaScript', 'TypeScript', 'React', 'Git'],
      'mobile developer': ['React Native', 'JavaScript', 'Git', 'TypeScript'],
      'backend developer': ['Node.js', 'SQL', 'Docker', 'Git', 'REST APIs'],
      'data analyst': ['SQL', 'Python', 'Data Analysis', 'Statistics'],
      'machine learning engineer': ['Python', 'Machine Learning', 'SQL', 'Git'],
    };
    const key = Object.keys(roleSkills).find((name) => targetRole.toLowerCase().includes(name));
    for (const name of roleSkills[key ?? ''] ?? []) {
      const current = targetSkills.find((item) => item.name === name);
      if (current) current.frequency += 2;
      else targetSkills.push({ name, frequency: 2 });
    }
  }

  if (!targetSkills.length) {
    targetSkills.push(
      { name: 'Git', frequency: 2 },
      { name: 'SQL', frequency: 2 },
      { name: 'Data Structures and Algorithms', frequency: 2 },
    );
  }

  const skills: SkillIntelligence[] = targetSkills.map((target) => {
    const found = existingMap.get(target.name.toLowerCase());
    const proficiency = found?.proficiency ?? 'missing';
    return {
      name: target.name,
      category: normalizeSkill(target.name).category,
      proficiency,
      confidence: found?.confidence ?? 0.35,
      evidence: found?.evidence ?? [],
      priority: target.frequency >= 3 || proficiency === 'missing' ? 'high' : target.frequency >= 2 ? 'medium' : 'low',
    };
  });

  const acquired = skills.filter((skill) => skill.proficiency === 'acquired').length;
  const partial = skills.filter((skill) => skill.proficiency === 'partial').length;
  const missing = skills.filter((skill) => skill.proficiency === 'missing').length;
  const readiness = skills.length
    ? Math.round(((acquired + partial * 0.5) / skills.length) * 100)
    : 0;

  return { skills, acquired, partial, missing, readiness };
}

function resourcesFor(skill: string) {
  return resourceCatalog[skill] ?? resourceCatalog.default.map((resource) => ({ ...resource, skill }));
}

export function generateLearningPlan(candidate: CandidateInput, dailyHours = 2): PersonalizedLearningPlan {
  const gapAnalysis = analyzeSkillGaps(candidate);
  const role = candidate.preferences?.targetRole?.trim() || 'your target role';
  const hours = Math.min(6, Math.max(0.5, dailyHours));
  const ordered = [...gapAnalysis.skills].sort((left, right) => {
    const rank = { missing: 0, partial: 1, acquired: 2 };
    if (rank[left.proficiency] !== rank[right.proficiency]) return rank[left.proficiency] - rank[right.proficiency];
    const priority = { high: 0, medium: 1, low: 2 };
    return priority[left.priority] - priority[right.priority];
  });

  const moduleFor = (skill: SkillIntelligence): LearningModule => {
    const targetProficiency = skill.proficiency === 'acquired' ? 'advanced'
      : skill.proficiency === 'partial' ? 'working'
      : 'foundations';
    const effort = skill.priority === 'high' ? 18 : skill.priority === 'medium' ? 12 : 8;
    return {
      skill: skill.name,
      reason: `This skill is relevant to ${role}; current evidence is ${skill.proficiency}.`,
      targetProficiency,
      objectives: [
        `Explain the core concepts of ${skill.name}.`,
        `Apply ${skill.name} in a practical exercise.`,
        `Demonstrate ${skill.name} in a portfolio project.`,
      ],
      topics: targetProficiency === 'foundations'
        ? ['Core concepts', 'Basic syntax and setup', 'Common patterns']
        : ['Design patterns', 'Real-world constraints', 'Performance and testing'],
      prerequisites: targetProficiency === 'foundations' ? ['Basic computer literacy'] : ['Core programming fundamentals'],
      exercises: [`Complete guided exercises for ${skill.name}.`, `Review and explain the solution of a related challenge.`],
      miniProject: `Build a small ${skill.name} project that solves one practical problem.`,
      durationHours: effort,
      resources: resourcesFor(skill.name),
      completionCriteria: 'Complete the assessment and practical project with no unresolved core-concept errors.',
      assessment: `Timed knowledge check and implementation task for ${skill.name}.`,
    };
  };

  const missing = ordered.filter((skill) => skill.proficiency === 'missing');
  const partial = ordered.filter((skill) => skill.proficiency === 'partial');
  const acquired = ordered.filter((skill) => skill.proficiency === 'acquired');
  const weekCapacity = Math.max(1, Math.round(hours * 5 / 4));
  const phases: LearningPhase[] = ([
    {
      name: 'Foundation',
      durationWeeks: missing.length ? Math.max(2, Math.ceil(missing.slice(0, 3).reduce((sum, item) => sum + (item.priority === 'high' ? 2 : 1), 0))) : 1,
      modules: missing.slice(0, 3).map(moduleFor),
    },
    {
      name: 'Intermediate',
      durationWeeks: Math.max(2, Math.ceil(partial.length + weekCapacity / 2)),
      modules: partial.slice(0, 4).map(moduleFor),
    },
    {
      name: 'Advanced',
      durationWeeks: acquired.length ? Math.max(2, acquired.length) : 2,
      modules: acquired.slice(0, 4).map(moduleFor),
    },
    {
      name: 'Job-ready application',
      durationWeeks: 2,
      modules: ordered.slice(0, 3).map((skill) => ({
        ...moduleFor(skill),
        miniProject: `Create a ${role} portfolio project that demonstrates ${skill.name} and explains the implementation.`,
      })),
    },
  ] as LearningPhase[]).filter((phase) => phase.modules.length > 0);

  const fingerprintInput = JSON.stringify({
    role,
    skills: gapAnalysis.skills.map((skill) => [skill.name, skill.proficiency, skill.priority]),
  });
  return {
    targetRole: role,
    dailyHours: hours,
    pace: hours >= 3 ? 'focused' : 'steady',
    progressFingerprint: Buffer.from(fingerprintInput).toString('base64'),
    generatedAt: new Date().toISOString(),
    gapAnalysis,
    phases,
  };
}

export function answerLearningAssistant(question: string, candidate: CandidateInput, plan?: PersonalizedLearningPlan): {
  answer: string;
  mode: LearningMode;
  resources: LearningResource[];
  suggestedNextStep: string;
} {
  const normalized = question.toLowerCase();
  const mode: LearningMode = /\b(video|watch|playlist|lecture|youtube)\b/.test(normalized) ? 'WATCH'
    : /\b(podcast|listen|audio)\b/.test(normalized) ? 'LISTEN'
    : /\b(problem|practice|exercise|project|code|coding)\b/.test(normalized) ? 'PRACTISE'
    : 'READ';
  const role = candidate.preferences?.targetRole?.trim() || 'your target role';
  const skillMention = plan?.gapAnalysis.skills.find((skill) => normalized.includes(skill.name.toLowerCase()))
    ?? plan?.gapAnalysis.skills.find((skill) => normalized.includes(skill.name.split(' ')[0].toLowerCase()));
  const skill = skillMention?.name ?? 'Data Structures and Algorithms';
  const resources = resourcesFor(skill).filter((resource) => {
    if (mode === 'WATCH') return resource.type === 'video' || resource.type === 'course';
    if (mode === 'LISTEN') return resource.type === 'audio';
    if (mode === 'PRACTISE') return resource.type === 'interactive';
    return resource.type === 'reading' || resource.type === 'course';
  });
  const fallbackResources = resources.length ? resources : resourcesFor(skill);
  const answer = [
    `For ${role}, I recommend starting with ${skill} at ${skillMention?.proficiency ?? 'your current'} level.`,
    plan?.gapAnalysis.readiness !== undefined
      ? `Your estimated target-role readiness is ${plan.gapAnalysis.readiness}%, based on evidence in your resume and job requirements.`
      : 'This recommendation uses evidence from your current profile and target job requirements.',
    mode === 'PRACTISE'
      ? 'Complete one focused exercise, explain the solution out loud, then apply it in a small project.'
      : mode === 'WATCH'
        ? 'Use the selected video or course as guided instruction, then implement the concept yourself.'
        : 'Study the selected material in short segments and verify understanding with a self-explanation and exercise.',
  ].join(' ');
  return {
    answer,
    mode,
    resources: fallbackResources,
    suggestedNextStep: `Spend 25-45 minutes on ${skill}, record what you completed, and add one evidence-based project artifact.`,
  };
}
