import type { CandidatePreferences } from '../types/profile';
import type { Job } from '../types/job';

const countryTerms: Record<string, string[]> = {
  GB: ['united kingdom', 'uk', 'gb', 'england', 'scotland', 'wales', 'northern ireland'],
  US: ['united states', 'usa', 'us'],
  IN: ['india', 'in'],
};

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
}

function containsPhrase(haystack: string, needle: string) {
  const phrase = normalize(needle);
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(normalize(haystack));
}

function inferredCountryCode(value: string) {
  const normalized = normalize(value);
  if (countryTerms.GB.includes(normalized)) return 'GB';
  if (countryTerms.US.includes(normalized)) return 'US';
  if (countryTerms.IN.includes(normalized)) return 'IN';
  return '';
}

function getCountryTerms(country: string, countryCode: string) {
  const code = countryCode.toUpperCase() || inferredCountryCode(country);
  return countryTerms[code] ?? [normalize(country)].filter(Boolean);
}

function matchesLocation(job: Job, preferences: CandidatePreferences) {
  const location = preferences.location.trim();
  if (!location) return true;

  const city = preferences.locationDetails?.city?.trim() ?? '';
  const country = preferences.locationDetails?.country ?? '';
  const countryCode = (preferences.locationDetails?.countryCode || inferredCountryCode(location)).toUpperCase();
  const jobCountryCode = (job.countryCode ?? '').toUpperCase();
  const jobLocations = [job.location, ...(job.secondaryLocations ?? []), job.country].filter((value): value is string => Boolean(value));
  const isCountryPreference = !city && Boolean(countryCode || inferredCountryCode(location));
  const countrySearchTerms = getCountryTerms(country || location, countryCode);
  const workMode = normalize(job.workMode);

  if (workMode === 'remote') {
    if (job.remoteEligibility) {
      const eligibility = normalize(job.remoteEligibility);
      if (/\b(worldwide|global|anywhere|location independent)\b/.test(eligibility)) return true;
      const terms = [...(city ? [city] : []), ...countrySearchTerms];
      return terms.some((term) => containsPhrase(eligibility, term));
    }

    if (countryCode && jobCountryCode && countryCode !== jobCountryCode) return false;
    if (job.country && countrySearchTerms.length && !countrySearchTerms.some((term) => containsPhrase(job.country ?? '', term))) {
      return false;
    }
    return true;
  }

  if (countryCode && jobCountryCode && countryCode !== jobCountryCode) return false;
  if (city) return jobLocations.some((value) => containsPhrase(value, city));
  if (isCountryPreference) {
    if (countryCode && jobCountryCode === countryCode) return true;
    return countrySearchTerms.some((term) => jobLocations.some((value) => containsPhrase(value, term)));
  }
  return jobLocations.some((value) => containsPhrase(value, location));
}

function preferredWorkModes(value: string) {
  const normalized = normalize(value);
  if (!normalized || normalized.includes('any') || normalized.includes('flexible')) return [];
  return normalized.split(/[,/&]| or /i).map((mode) => {
    if (mode.includes('remote') || mode.includes('work from home') || mode.includes('work from anywhere') || mode.includes('wfh')) return 'remote';
    if (mode.includes('onsite') || mode.includes('on-site')) return 'onsite';
    if (mode.includes('hybrid')) return 'hybrid';
    return mode;
  });
}

function canonicalEmploymentType(value: string) {
  const normalized = normalize(value).replace(/[-_]/g, ' ');
  if (/\bintern(ship)?\b/.test(normalized)) return 'internship';
  if (/\bpart\s*time\b/.test(normalized)) return 'part-time';
  if (/\bcontract(?:or)?\b|\bfixed\s*term\b/.test(normalized)) return 'contract';
  if (/\bfull\s*time\b|\bpermanent\b/.test(normalized)) return 'full-time';
  return normalized;
}

function preferredEmploymentTypes(value: string) {
  const normalized = normalize(value);
  if (!normalized || normalized === 'any' || normalized === 'flexible') return [];
  return normalized.split(/[,/&]| or /i).map(canonicalEmploymentType).filter(Boolean);
}

function preferenceExperience(value: string) {
  const normalized = normalize(value);
  if (normalized.includes('student') || normalized.includes('no experience') || normalized.includes('fresher')) {
    return { level: 0, maximumYears: 0 };
  }
  const range = normalized.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/);
  if (range) {
    const maximumYears = Number(range[2]);
    return { level: maximumYears <= 2 ? 0 : maximumYears <= 5 ? 1 : maximumYears <= 10 ? 2 : 3, maximumYears };
  }
  const plus = normalized.match(/(\d+(?:\.\d+)?)\s*\+/);
  if (plus) {
    const minimumYears = Number(plus[1]);
    return { level: minimumYears >= 10 ? 3 : minimumYears >= 5 ? 2 : minimumYears >= 2 ? 1 : 0, maximumYears: Number.POSITIVE_INFINITY };
  }
  if (normalized.includes('entry') || normalized.includes('junior')) return { level: 0, maximumYears: 2 };
  if (normalized.includes('mid')) return { level: 1, maximumYears: 5 };
  if (normalized.includes('senior')) return { level: 2, maximumYears: 10 };
  if (normalized.includes('lead') || normalized.includes('principal')) return { level: 3, maximumYears: Number.POSITIVE_INFINITY };
  return undefined;
}

function seniorityBand(value: string) {
  const normalized = normalize(value);
  if (/\b(intern|student|graduate|entry|junior|associate)\b/.test(normalized)) return 0;
  if (/\bmid(?:dle)?(?:[- ]level)?\b/.test(normalized)) return 1;
  if (/\b(senior|staff|principal)\b/.test(normalized)) return 2;
  if (/\b(lead|director|executive|manager)\b/.test(normalized)) return 3;
  return undefined;
}

function requiredExperienceYears(value: string) {
  const matches = [...normalize(value).matchAll(/(\d+)\s*(?:-|to)\s*(\d+)|(\d+)\s*\+?\s*(?:years?|yrs?)/g)];
  return matches.reduce((max, match) => Math.max(max, Number(match[1] ?? match[3] ?? 0)), 0);
}

export function matchesSavedPreferences(job: Job, preferences?: CandidatePreferences) {
  if (!preferences) return true;

  const modes = preferredWorkModes(preferences.workMode);
  const jobMode = normalize(job.workMode).replace('on-site', 'onsite');
  if (modes.length && !modes.includes(jobMode)) return false;
  const employmentTypes = preferredEmploymentTypes(preferences.employmentType ?? '');
  if (employmentTypes.length && !employmentTypes.includes(canonicalEmploymentType(job.employmentType))) return false;
  if (!matchesLocation(job, preferences)) return false;

  const experience = preferenceExperience(preferences.experienceLevel);
  if (experience) {
    const jobLevel = seniorityBand(job.seniority || job.title);
    if (jobLevel !== undefined && jobLevel > experience.level) return false;
    if (requiredExperienceYears(job.requiredExperience ?? '') > experience.maximumYears) return false;
  }

  return true;
}
