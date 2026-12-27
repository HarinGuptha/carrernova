const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeSkillGaps,
  answerLearningAssistant,
  generateLearningPlan,
} = require('../lib/services/learningIntelligence.js');

test('normalizes and distinguishes evidence-aware skill gaps', () => {
  const candidate = {
    profile: {
      skills: ['JavaScript', 'Git'],
      projects: ['Built a JavaScript shopping application'],
      experience: ['Used Git in a team internship'],
    },
    preferences: { targetRole: 'Frontend Developer' },
    recommendations: [{
      requiredSkills: ['React', 'JavaScript', 'TypeScript'],
      missingSkills: ['React', 'Testing'],
    }],
  };

  const gaps = analyzeSkillGaps(candidate);
  assert.equal(gaps.skills.some((skill) => skill.name === 'JavaScript'), true);
  assert.equal(gaps.skills.find((skill) => skill.name === 'Git')?.proficiency, 'acquired');
  assert.equal(gaps.skills.find((skill) => skill.name === 'JavaScript')?.proficiency, 'acquired');
  assert.equal(gaps.skills.find((skill) => skill.name === 'React')?.proficiency, 'missing');
});

test('generates a personalized phased roadmap from actual candidate evidence', () => {
  const plan = generateLearningPlan({
    profile: {
      skills: ['Python'],
      projects: ['Python data analysis dashboard'],
    },
    preferences: { targetRole: 'Data Analyst' },
    recommendations: [{ requiredSkills: ['SQL', 'Python', 'Statistics'] }],
  }, 2);

  assert.equal(plan.targetRole, 'Data Analyst');
  assert.equal(plan.phases.length > 0, true);
  assert.equal(plan.phases.some((phase) => phase.modules.length > 0), true);
  assert.equal(plan.phases.flatMap((phase) => phase.modules).some((module) => module.resources.length > 0), true);
});

test('assistant selects a learning mode and never fabricates resource metadata', () => {
  const candidate = {
    preferences: { targetRole: 'Backend Developer' },
    profile: { skills: ['Java', 'SQL'] },
  };
  const plan = generateLearningPlan(candidate, 2);
  const response = answerLearningAssistant('Find a Java multithreading playlist', candidate, plan);

  assert.equal(response.mode, 'WATCH');
  assert.equal(response.resources.length > 0, true);
  assert.equal(response.resources.every((resource) => resource.url.startsWith('https://')), true);
  assert.equal(response.resources.every((resource) => resource.isFree === true), true);
});
