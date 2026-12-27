import type { Job } from './types';

export type CandidateData = {
  reviewedProfile?: {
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
    dreamCompany?: string;
    location?: string;
    country?: string;
    workMode?: string;
    employmentType?: string;
    experienceLevel?: string;
    locationDetails?: { country?: string; countryCode?: string; city?: string; state?: string };
  };
};

type MatchDiagnostics = {
  locationRejected: number;
  locationEligible: number;
  workModeRejected: number;
  workModeEligible: number;
  roleDomainRejected: number;
  experienceRejected: number;
  domainRelevant: number;
  roleRelevant: number;
  experienceCompatible: number;
  skillRelevant: number;
};

type ScoreBreakdown = {
  roleScore: number;
  domainScore: number;
  locationScore: number;
  workModeScore: number;
  experienceScore: number;
  skillScore: number;
  companyPreferenceScore: number;
  finalScore: number | null;
};

export type JobRecommendation = {
  jobId: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  matchReasons: string[];
  source: Job['source'];
  companyId?: string;
  companyName?: string;
  title: string;
  jobUrl?: string;
  applicationUrl?: string;
  location?: string;
  country?: string;
  countryCode?: string;
  secondaryLocations?: string[];
  workMode: Job['workMode'];
  remoteEligibility?: string;
  employmentType: Job['employmentType'];
  seniority?: string;
  requiredExperience?: string;
  description: string;
  requiredSkills: string[];
  skills?: string[];
  preferredSkills?: string[];
  tags?: string[];
  qualifications?: string[];
  requiredQualifications?: string[];
  preferredQualifications?: string[];
  compensation?: string;
  currency?: string;
  searchText: string;
  sourceJobId: string;
  fetchedAt: string;
  isActive: boolean;
  publishedAt?: string;
  updatedAt?: string;
};

function text(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function list(values: unknown) {
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string').map(text).filter(Boolean) : [];
}

function containsTerm(haystack: string, needle: string) {
  return needle.length > 1 && haystack.includes(needle);
}

function canonicalDomain(value: string) {
  const normalized = text(value);
  if (['software', 'software engineering', 'technology', 'tech', 'information technology', 'it'].includes(normalized)) return 'software';
  if (['data', 'data science', 'analytics'].includes(normalized)) return 'data';
  if (['finance', 'financial services', 'banking', 'accounting'].includes(normalized)) return 'finance';
  return normalized;
}

function canonicalRole(value: string) {
  const normalized = text(value);
  if (['sde', 'software engineer', 'software developer', 'backend developer', 'frontend developer', 'full stack developer', 'full-stack developer'].includes(normalized)) return 'software engineering';
  return normalized;
}

const domainTerms: Record<string, string[]> = {
  finance: ['finance', 'financial', 'banking', 'investment', 'accounting', 'risk', 'fintech', 'audit'],
  software: ['software', 'engineering', 'developer', 'programming', 'backend', 'frontend', 'mobile', 'web'],
  data: ['data', 'analytics', 'analyst', 'machine learning', 'artificial intelligence', 'ml', 'bi'],
  design: ['design', 'ux', 'ui', 'product design', 'visual'],
  marketing: ['marketing', 'growth', 'content', 'brand', 'seo', 'social media'],
  sales: ['sales', 'account executive', 'business development', 'partnerships'],
};

function normalizedLocation(value?: string) {
  return text(value ?? '')
    .replace(/\bunited states of america\b|\bunited states\b|\busa\b|\bus\b|\bamerica\b/g, 'united states')
    .replace(/\b(remote|hybrid|on[- ]?site|office)\b/g, ' ')
    .replace(/[|/,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countryMatches(candidateCountry: string, jobLocation: string, jobCountry: string, jobCountryCode: string) {
  const country = canonicalCountry(candidateCountry);
  const postingCountry = canonicalCountry(jobCountry);
  if (!country) return false;
  if (country === postingCountry || jobLocation.includes(country)) return true;
  if (country === 'united kingdom') return /\b(uk|gb|england|scotland|wales|northern ireland)\b/.test(jobLocation);
  if (country === 'india') return jobCountryCode === 'in';
  return false;
}

function canonicalCountry(value: string) {
  const normalized = text(value).replace(/[.]/g, '');
  if (['england', 'scotland', 'wales', 'northern ireland', 'uk', 'gb', 'great britain', 'united kingdom'].includes(normalized)) {
    return 'united kingdom';
  }
  if (['usa', 'us', 'united states', 'united states of america'].includes(normalized)) return 'united states';
  return normalized;
}

function countryFromCode(value: string) {
  const countries: Record<string, string> = {
    gb: 'united kingdom',
    in: 'india',
    us: 'united states',
  };
  return countries[value] ?? '';
}

function locationMatches(candidateLocation: string, jobLocation: string, jobWorkMode: string) {
  const candidate = normalizedLocation(candidateLocation);
  const job = normalizedLocation(jobLocation);
  if (!candidate || !job) return false;
  if (jobWorkMode === 'remote' && (job.includes(candidate) || candidate.includes(job))) return true;
  const candidateParts = candidate.split(' ').filter((part) => part.length > 2);
  return candidateParts.some((part) => job.includes(part));
}

function preferredWorkModes(value: string) {
  if (!value || value.includes('any work mode') || value.includes('flexible') || value === 'any') return [];
  return value.split(/[,/&]| or /i).map((item) => {
    const mode = text(item);
    if (mode.includes('work from home') || mode.includes('work from anywhere') || mode.includes('wfh')) return 'remote';
    if (mode.includes('on-site') || mode.includes('onsite')) return 'onsite';
    return mode;
  }).filter(Boolean);
}

function canonicalEmploymentType(value: string) {
  const normalized = text(value).replace(/[-_]/g, ' ');
  if (/\bintern(ship)?\b/.test(normalized)) return 'internship';
  if (/\bpart\s*time\b/.test(normalized)) return 'part-time';
  if (/\bcontract(?:or)?\b|\bfixed\s*term\b/.test(normalized)) return 'contract';
  if (/\bfull\s*time\b|\bpermanent\b/.test(normalized)) return 'full-time';
  return normalized;
}

function preferredEmploymentTypes(value: string) {
  const normalized = text(value);
  if (!normalized || normalized === 'any' || normalized === 'flexible') return [];
  return normalized.split(/[,/&]| or /i).map(canonicalEmploymentType).filter(Boolean);
}

function experiencePreferenceBand(value: string) {
  const normalized = text(value).replace(/[–—]/g, '-');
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

function jobSeniorityBand(value: string) {
  const normalized = text(value);
  if (/\b(intern|student|graduate|entry|junior|associate)\b/.test(normalized)) return 0;
  if (/\bmid(?:dle)?(?:[- ]level)?\b/.test(normalized)) return 1;
  if (/\b(senior|staff|principal)\b/.test(normalized)) return 2;
  if (/\b(lead|director|executive|manager)\b/.test(normalized)) return 3;
  return undefined;
}

function experienceYears(candidate: CandidateData) {
  const preference = text(candidate.preferences?.experienceLevel);
  const numericPreference = Number(preference);
  if (Number.isFinite(numericPreference) && numericPreference >= 0) return numericPreference;
  const evidence = text([
    ...(candidate.reviewedProfile?.experience ?? []),
    ...(candidate.reviewedProfile?.projects ?? []),
    candidate.preferences?.experienceLevel,
  ].join(' '));
  const matches = [...evidence.matchAll(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/g)];
  return matches.reduce((max, match) => Math.max(max, Number(match[1])), 0);
}

function requiredExperienceYears(job: Job) {
  const matches = [...text(job.requiredExperience).matchAll(/(\d+)\s*(?:-|to)\s*(\d+)|(\d+)\s*\+?\s*(?:years?|yrs?)/g)];
  return matches.reduce((max, match) => Math.max(max, Number(match[1] ?? match[3] ?? 0)), 0);
}

function domainMatch(domain: string, jobText: string) {
  const terms = domainTerms[canonicalDomain(domain)] ?? [canonicalDomain(domain)];
  return terms.some((term) => containsTerm(jobText, term));
}

function roleMatch(role: string, title: string) {
  const canonical = canonicalRole(role);
  const normalizedTitle = text(title);
  if (!canonical) return true;
  if (canonical === 'software engineering') {
    return ['software', 'developer', 'engineer', 'sde', 'backend', 'frontend', 'full stack', 'mobile'].some((term) => containsTerm(normalizedTitle, term));
  }
  return containsTerm(normalizedTitle, canonical)
    || canonical.split(/\s+/).some((term) => term.length > 2 && containsTerm(normalizedTitle, term));
}

export function scoreJob(
  job: Job,
  candidate: CandidateData,
  diagnostics?: MatchDiagnostics,
  breakdown?: ScoreBreakdown,
): JobRecommendation | null {
  const profile = candidate.reviewedProfile ?? {};
  const preferences = candidate.preferences ?? {};
  const jobText = text([job.title, job.description, job.department, job.location, job.country, job.remoteEligibility].join(' '));
  const candidateSkills = list(profile.skills);
  const jobSkills = list(job.requiredSkills);
  const matchedSkills = candidateSkills.filter((skill) => jobSkills.some((required) => required === skill || containsTerm(jobText, skill)));
  const skillRelevant = jobSkills.length
    ? matchedSkills.length > 0
    : candidateSkills.some((skill) => containsTerm(jobText, skill));
  const missingSkills = jobSkills.filter((skill) => !matchedSkills.includes(skill));
  const reasons: string[] = [];
  let score = 0;
  const candidateLocation = text(preferences.locationDetails?.city || preferences.location);
  const candidateCountryCode = text(preferences.locationDetails?.countryCode).toLowerCase();
  const candidateCountry = text(preferences.locationDetails?.country)
    || countryFromCode(candidateCountryCode)
    || text(preferences.location);
  const hasSpecificCity = Boolean(preferences.locationDetails?.city);
  const jobLocation = normalizedLocation(job.location);
  const modes = preferredWorkModes(text(preferences.workMode));
  const jobMode = text(job.workMode).replace('on-site', 'onsite');
  const hasLocationPreference = Boolean(candidateLocation);
  const hasModePreference = modes.length > 0;
  const jobCountry = normalizedLocation(job.country ?? '');
  const jobLocationText = normalizedLocation([job.location, ...(job.secondaryLocations ?? []), job.country].filter(Boolean).join(' '));
  const jobCountryCode = text(job.countryCode).toLowerCase();
  const countryCodeMismatch = Boolean(candidateCountryCode && jobCountryCode && jobCountryCode !== candidateCountryCode);
  const countryCodesAgree = Boolean(candidateCountryCode && jobCountryCode && jobCountryCode === candidateCountryCode);
  const remoteCountryMismatch = Boolean(
    (preferences.locationDetails?.country || candidateCountryCode)
      && jobCountry
      && !countryCodesAgree
      && !countryMatches(candidateCountry, jobCountry, jobCountry, jobCountryCode),
  );
  const localLocationMatch = !countryCodeMismatch && (
    locationMatches(candidateLocation, jobLocationText, jobMode)
      || (!hasSpecificCity && countryMatches(candidateCountry, jobLocationText, jobCountry, jobCountryCode))
      || (!hasSpecificCity && Boolean(candidateCountryCode && jobCountryCode === candidateCountryCode))
  );
  const remoteEligibility = text(job.remoteEligibility);
  const remoteWorldwide = /\b(worldwide|global|anywhere|location independent)\b/.test(remoteEligibility);
  const remoteLocationMatch = jobMode === 'remote' && (
    remoteWorldwide
      || (remoteEligibility
        ? locationMatches(candidateLocation, remoteEligibility, jobMode)
          || countryMatches(candidateCountry, remoteEligibility, remoteEligibility, jobCountryCode)
        : !countryCodeMismatch && !remoteCountryMismatch)
  );
  const locationMatch = jobMode === 'remote' ? remoteLocationMatch : localLocationMatch;
  const modeMatch = modes.includes(jobMode) || (jobMode === 'remote' && modes.includes('remote'));
  const targetRole = canonicalRole(preferences.targetRole ?? '');
  const roleRelevant = roleMatch(targetRole, job.title);
  const domain = canonicalDomain(preferences.domain ?? '');
  const domainRelevant = !domain || domainMatch(domain, jobText);

  if (hasLocationPreference && !locationMatch) {
    if (diagnostics) diagnostics.locationRejected += 1;
    if (breakdown) breakdown.finalScore = null;
    return null;
  }
  if (diagnostics) diagnostics.locationEligible += 1;
  if (hasModePreference && !modeMatch) {
    if (diagnostics) diagnostics.workModeRejected += 1;
    if (breakdown) breakdown.finalScore = null;
    return null;
  }
  if (diagnostics) diagnostics.workModeEligible += 1;
  const employmentTypes = preferredEmploymentTypes(preferences.employmentType ?? '');
  if (employmentTypes.length && !employmentTypes.includes(canonicalEmploymentType(job.employmentType))) {
    if (breakdown) breakdown.finalScore = null;
    return null;
  }
  if ((targetRole && !roleRelevant || domain && !domainRelevant) && !skillRelevant) {
    if (diagnostics) diagnostics.roleDomainRejected += 1;
    if (breakdown) breakdown.finalScore = null;
    return null;
  }

  if (jobSkills.length) {
    const skillScore = Math.min(42, Math.round((matchedSkills.length / jobSkills.length) * 42));
    score += skillScore;
    if (breakdown) breakdown.skillScore = skillScore;
    if (matchedSkills.length) reasons.push(`${matchedSkills.length} skill match${matchedSkills.length === 1 ? '' : 'es'}`);
  } else if (candidateSkills.some((skill) => containsTerm(jobText, skill))) {
    score += 20;
    if (breakdown) breakdown.skillScore = 20;
    reasons.push('Resume skills appear in the role');
  } else if (breakdown) {
    breakdown.skillScore = 0;
  }
  if (diagnostics && skillRelevant) {
    diagnostics.skillRelevant += 1;
  }

  if (diagnostics && roleRelevant) diagnostics.roleRelevant += 1;
  if (targetRole && roleRelevant) {
    score += 24;
    if (breakdown) breakdown.roleScore = 24;
    reasons.push('Target role matches');
  } else if (breakdown) {
    breakdown.roleScore = 0;
  }

  if (diagnostics && domainRelevant) diagnostics.domainRelevant += 1;
  if (domain && domainRelevant) {
    score += 10;
    if (breakdown) breakdown.domainScore = 10;
    reasons.push(`${preferences.domain} domain match`);
  } else if (domain) {
    score -= 10;
    if (breakdown) breakdown.domainScore = -10;
  } else if (breakdown) {
    breakdown.domainScore = 0;
  }

  const dreamCompany = text(preferences.dreamCompany);
  if (dreamCompany && text(job.companyName).includes(dreamCompany)) {
    score += 8;
    if (breakdown) breakdown.companyPreferenceScore = 8;
    reasons.push('Dream company match');
  } else if (breakdown) {
    breakdown.companyPreferenceScore = 0;
  }

  if (hasLocationPreference && locationMatch) {
    score += 15;
    if (breakdown) breakdown.locationScore = 15;
    reasons.push(`${preferences.location} location match`);
  } else if (hasLocationPreference && jobMode === 'remote') {
    score += 5;
    if (breakdown) breakdown.locationScore = 5;
    reasons.push('Remote role can work from your preferred location');
  } else if (breakdown) {
    breakdown.locationScore = 0;
  }

  if (hasModePreference && modeMatch) {
    score += 10;
    if (breakdown) breakdown.workModeScore = 10;
    reasons.push('Preferred work mode matches');
  } else if (breakdown) {
    breakdown.workModeScore = 0;
  }

  const experienceLevel = text(preferences.experienceLevel);
  const candidateYears = experienceYears(candidate);
  const requiredYears = requiredExperienceYears(job);
  const experienceBand = experiencePreferenceBand(experienceLevel);
  const jobBand = jobSeniorityBand(job.seniority || job.title);
  if (experienceBand && (
    (jobBand !== undefined && jobBand > experienceBand.level)
      || requiredYears > experienceBand.maximumYears
  )) {
    if (diagnostics) diagnostics.experienceRejected += 1;
    if (breakdown) breakdown.finalScore = null;
    return null;
  }
  if (experienceLevel.includes('fresh') || experienceLevel.includes('entry') || experienceBand?.level === 0) {
    if (diagnostics) diagnostics.experienceCompatible += 1;
    score += 3;
    if (breakdown) breakdown.experienceScore = 3;
    reasons.push('Suitable for early-career experience');
  } else if (requiredYears > 0 && candidateYears >= requiredYears) {
    if (diagnostics) diagnostics.experienceCompatible += 1;
    score += 5;
    if (breakdown) breakdown.experienceScore = 5;
    reasons.push('Experience level fits the role');
  } else if (requiredYears > candidateYears + 1) {
    if (diagnostics) diagnostics.experienceCompatible += 1;
    score -= 8;
    if (breakdown) breakdown.experienceScore = -8;
  } else if (diagnostics) {
    diagnostics.experienceCompatible += 1;
    if (breakdown) breakdown.experienceScore = 0;
  } else if (breakdown) {
    breakdown.experienceScore = 0;
  }

  if (profile.education?.length || profile.projects?.length || profile.certifications?.length || profile.experience?.length) {
    score += 5;
    reasons.push('Profile evidence is available');
  }

  const educationText = text((profile.education ?? []).join(' '));
  const educationRequirement = text(`${job.title} ${job.description}`);
  if (educationText && ['computer science', 'engineering', 'finance', 'accounting', 'mba'].some((term) => educationRequirement.includes(term) && educationText.includes(term))) {
    score += 3;
    reasons.push('Education aligns with the role');
  }

  const finalScore = Math.max(0, Math.min(100, score));
  if (breakdown) breakdown.finalScore = finalScore;
  return {
    jobId: job.id,
    matchScore: finalScore,
    matchedSkills: matchedSkills.map((skill) => jobSkills.find((item) => item === skill) ?? skill),
    missingSkills,
    matchReasons: reasons,
    source: job.source,
    ...(job.companyId ? { companyId: job.companyId } : {}),
    ...(job.companyName ? { companyName: job.companyName } : {}),
    title: job.title,
    ...(job.jobUrl ? { jobUrl: job.jobUrl } : {}),
    ...(job.applicationUrl ? { applicationUrl: job.applicationUrl } : {}),
    ...(job.location ? { location: job.location } : {}),
    ...(job.country ? { country: job.country } : {}),
    ...(job.countryCode ? { countryCode: job.countryCode } : {}),
    ...(job.secondaryLocations ? { secondaryLocations: job.secondaryLocations } : {}),
    workMode: job.workMode,
    ...(job.remoteEligibility ? { remoteEligibility: job.remoteEligibility } : {}),
    employmentType: job.employmentType,
    ...(job.seniority ? { seniority: job.seniority } : {}),
    ...(job.requiredExperience ? { requiredExperience: job.requiredExperience } : {}),
    description: job.description,
    requiredSkills: job.requiredSkills,
    ...(job.skills ? { skills: job.skills } : {}),
    ...(job.preferredSkills ? { preferredSkills: job.preferredSkills } : {}),
    ...(job.tags ? { tags: job.tags } : {}),
    ...(job.qualifications ? { qualifications: job.qualifications } : {}),
    ...(job.requiredQualifications ? { requiredQualifications: job.requiredQualifications } : {}),
    ...(job.preferredQualifications ? { preferredQualifications: job.preferredQualifications } : {}),
    ...(job.compensation ? { compensation: job.compensation } : {}),
    ...(job.currency ? { currency: job.currency } : {}),
    searchText: job.searchText,
    sourceJobId: job.sourceJobId,
    fetchedAt: job.fetchedAt,
    isActive: job.isActive,
    ...(job.publishedAt ? { publishedAt: job.publishedAt } : {}),
    ...(job.updatedAt ? { updatedAt: job.updatedAt } : {}),
  };
}

type RecommendationBuildResult = {
  recommendations: JobRecommendation[];
  diagnostics: MatchDiagnostics;
  sourceEligible: Map<string, number>;
  sourceRelevant: Map<string, number>;
  companyCounts: Map<string, number>;
  scoredRecommendationCount: number;
};

export function buildPersonalizedRecommendations(
  candidate: CandidateData,
  jobs: Job[],
): RecommendationBuildResult {
  const diagnostics: MatchDiagnostics = {
    locationRejected: 0,
    locationEligible: 0,
    workModeRejected: 0,
    workModeEligible: 0,
    roleDomainRejected: 0,
    experienceRejected: 0,
    domainRelevant: 0,
    roleRelevant: 0,
    experienceCompatible: 0,
    skillRelevant: 0,
  };
  const sourceEligible = new Map<string, number>();
  const sourceRelevant = new Map<string, number>();
  const scoredRecommendations = jobs
    .map((job) => {
      const recommendation = scoreJob(job, candidate, diagnostics);
      if (recommendation) {
        sourceEligible.set(job.source, (sourceEligible.get(job.source) ?? 0) + 1);
        if (recommendation.matchScore >= 20) {
          sourceRelevant.set(job.source, (sourceRelevant.get(job.source) ?? 0) + 1);
        }
      }
      return recommendation;
    })
    .filter((recommendation): recommendation is JobRecommendation => (
      recommendation !== null && recommendation.matchScore >= 20
    ))
    .sort((left, right) => right.matchScore - left.matchScore);
  const jobsById = new Map(jobs.map((job) => [job.id, job]));
  const remainingRecommendations = [...scoredRecommendations];
  const recommendations: JobRecommendation[] = [];
  const companyCounts = new Map<string, number>();

  while (remainingRecommendations.length && recommendations.length < 100) {
    remainingRecommendations.sort((left, right) => {
      const leftJob = jobsById.get(left.jobId);
      const rightJob = jobsById.get(right.jobId);
      const leftCompany = leftJob?.companyId ?? leftJob?.companyName ?? leftJob?.source ?? '';
      const rightCompany = rightJob?.companyId ?? rightJob?.companyName ?? rightJob?.source ?? '';
      const leftScore = left.matchScore - Math.min((companyCounts.get(leftCompany) ?? 0) * 2, 8);
      const rightScore = right.matchScore - Math.min((companyCounts.get(rightCompany) ?? 0) * 2, 8);
      return rightScore - leftScore || right.matchScore - left.matchScore || left.jobId.localeCompare(right.jobId);
    });
    const recommendation = remainingRecommendations.shift();
    if (!recommendation) break;
    const companyJob = jobsById.get(recommendation.jobId);
    const company = companyJob?.companyId ?? companyJob?.companyName ?? companyJob?.source ?? '';
    companyCounts.set(company, (companyCounts.get(company) ?? 0) + 1);
    recommendations.push(recommendation);
  }

  return {
    recommendations,
    diagnostics,
    sourceEligible,
    sourceRelevant,
    companyCounts,
    scoredRecommendationCount: scoredRecommendations.length,
  };
}
