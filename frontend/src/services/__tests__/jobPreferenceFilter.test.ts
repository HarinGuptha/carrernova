import { describe, expect, test } from '@jest/globals';
import type { CandidatePreferences } from '../../types/profile';
import type { Job } from '../../types/job';
import { matchesSavedPreferences } from '../jobPreferenceFilter';

const preferences: CandidatePreferences = {
  targetRole: '',
  domain: '',
  dreamCompany: '',
  location: '',
  workMode: '',
  experienceLevel: '',
  employmentType: 'Internship',
};

function job(employmentType: string): Job {
  return {
    id: 'job-1',
    source: 'greenhouse',
    sourceJobId: 'job-1',
    title: 'Software Engineer',
    description: '',
    workMode: 'remote',
    employmentType,
    requiredSkills: [],
    fetchedAt: '2026-12-22T00:00:00.000Z',
    isActive: true,
    searchText: '',
  };
}

describe('saved employment type preference', () => {
  test('hides results with a different employment type', () => {
    expect(matchesSavedPreferences(job('full-time'), preferences)).toBe(false);
  });

  test('accepts equivalent employment type labels', () => {
    expect(matchesSavedPreferences(job('internship'), preferences)).toBe(true);
  });
});
