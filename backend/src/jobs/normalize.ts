import type { CompanySourceConfig, EmploymentType, Job, RawJob, WorkMode } from './types';

const skillVocabulary = [
  'JavaScript', 'TypeScript', 'React Native', 'React', 'Node.js', 'Python', 'Java',
  'SQL', 'MongoDB', 'Firebase', 'AWS', 'Docker', 'Kubernetes', 'Git', 'Machine Learning',
  'Deep Learning', 'NLP', 'TensorFlow', 'PyTorch', 'Spring Boot', 'C++', 'C#', 'HTML',
  'CSS', 'Angular', 'Vue', 'Flutter', 'Dart', 'REST API', 'GraphQL', 'Linux',
];

function decodeCodePoint(value: string, radix = 10) {
  const codePoint = Number.parseInt(value, radix);
  return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : ' ';
}

function clean(value: unknown) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6]|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => decodeCodePoint(code))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => decodeCodePoint(code, 16))
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeWorkMode(value: string, description: string): WorkMode {
  const explicitValue = value || labeledValue(description, 'work mode|workplace type|work arrangement') || '';
  const source = explicitValue.toLowerCase().replace(/[-_]/g, ' ');
  if (/\b(?:not|no|non) remote\b|\bremote (?:not available|not offered|not supported)\b/.test(source)) return explicitValue.trim();
  if (/\bremote\b|\bwork from home\b|\bwfh\b/.test(source)) return 'remote';
  if (/\bhybrid\b/.test(source)) return 'hybrid';
  if (/\bonsite\b|\bon site\b|\boffice\b/.test(source)) return 'onsite';
  return explicitValue.trim() || 'unknown';
}

function normalizeEmploymentType(value: string, title: string, description: string): EmploymentType {
  const explicitValue = value || labeledValue(description, 'employment type|job type|position type') || '';
  const source = explicitValue.toLowerCase().replace(/[-_]/g, ' ');
  if (/\bnot (?:full time|part time|internship|contract)\b/.test(source)) return explicitValue.trim();
  if (/\bintern(ship)?\b/.test(source)) return 'internship';
  if (/\bpart time\b/.test(source)) return 'part-time';
  if (/\bcontract(or)?\b/.test(source)) return 'contract';
  if (/\bfull time\b/.test(source)) return 'full-time';
  if (explicitValue) return explicitValue.trim();

  const titleValue = title.toLowerCase().replace(/[-_]/g, ' ');
  if (/\bintern(ship)?\b/.test(titleValue)) return 'internship';
  if (/\bcontract(or)?\b/.test(titleValue)) return 'contract';
  if (/\bthis is a full time (?:role|position)\b/i.test(description)) return 'full-time';
  return 'unknown';
}

function extractSkills(text: string) {
  const lowerText = text.toLowerCase();
  const matches = skillVocabulary.filter((skill) => {
    const escaped = skill.replace(/[.+#]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(^|[^a-z0-9])${escaped.toLowerCase()}([^a-z0-9]|$)`, 'i').test(lowerText);
  });
  return matches.filter((skill) => !matches.some((other) => {
    if (other === skill || other.length <= skill.length) return false;
    const escaped = skill.replace(/[.+#]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(other);
  }));
}

type QualificationKind = 'required' | 'preferred' | 'other';

function labeledValue(description: string, labels: string) {
  return description.match(new RegExp(`(?:^|\\n)\\s*(?:${labels})\\s*:\\s*([^\\n]+)`, 'i'))?.[1]?.trim();
}

function sectionHeadingKind(line: string): QualificationKind | undefined {
  const normalized = line.trim().replace(/:$/, '').toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  if (normalized.length > 100) return undefined;
  if (/^(preferred|nice to have|bonus|desirable|optional|desired)(?:\s+(?:skills|qualifications|requirements))?$/.test(normalized)) return 'preferred';
  if (/^(required|requirements|required skills|mandatory skills|required qualifications|essential qualifications|must have|minimum qualifications?|basic qualifications?|experience requirements|required experience|what you'll need|what you will need|what you bring)$/.test(normalized)) {
    return 'required';
  }
  if (/^(qualifications?|skills?|experience)$/.test(normalized)) return 'other';
  return undefined;
}

function isNonQualificationSection(line: string) {
  return /\b(responsibilities|what you'll do|what you will do|benefits|compensation|about us|about the company|our culture|our team|role overview|position summary|equal opportunity)\b/i.test(line);
}

function explicitKind(line: string): QualificationKind | undefined {
  if (/\b(?:not required|not mandatory|not a requirement|not preferred)\b/i.test(line)) return 'other';
  if (/\b(preferred|nice[- ]to[- ]have|bonus|desirable|optional|a plus)\b/i.test(line)) return 'preferred';
  if (/\b(required|must[- ]have|minimum|mandatory)\b/i.test(line)) return 'required';
  return undefined;
}

function classifiedDescription(description: string) {
  const requiredSkills = new Set<string>();
  const preferredSkills = new Set<string>();
  const skills = new Set<string>();
  const qualifications = new Set<string>();
  const requiredQualifications = new Set<string>();
  const preferredQualifications = new Set<string>();
  let currentSection: QualificationKind | undefined;

  for (const rawLine of description.split('\n')) {
    let line = rawLine.replace(/^\s*[-*•]\s*/, '').trim();
    if (!line) continue;

    const colon = line.indexOf(':');
    const heading = sectionHeadingKind(colon >= 0 ? line.slice(0, colon) : line);
    if (heading) {
      currentSection = heading;
      line = colon >= 0 ? line.slice(colon + 1).trim() : '';
      if (!line) continue;
    } else if (isNonQualificationSection(line) || /^[A-Z][^.!?]{0,80}:$/.test(line)) {
      currentSection = undefined;
      continue;
    }

    const kind = explicitKind(line) ?? currentSection;
    if (kind === 'required') requiredSkillsForLine(line).forEach((skill) => requiredSkills.add(skill));
    if (kind === 'preferred') requiredSkillsForLine(line).forEach((skill) => preferredSkills.add(skill));
    if (kind === 'other') requiredSkillsForLine(line).forEach((skill) => skills.add(skill));

    if (kind === 'required' && /\b(qualifications?|requirements?|experience|skills?|proficien(?:cy|t)|degree|certification|education)\b/i.test(line)) {
      requiredQualifications.add(line);
    } else if (kind === 'preferred' && /\b(qualifications?|experience|skills?|proficien(?:cy|t)|degree|certification|education)\b/i.test(line)) {
      preferredQualifications.add(line);
    } else if (kind === 'other' && /\b(qualifications?|experience|skills?|proficien(?:cy|t)|degree|certification|education|bachelor|master|doctorate|diploma)\b/i.test(line)) {
      qualifications.add(line);
    }
  }

  for (const skill of preferredSkills) requiredSkills.delete(skill);
  return {
    requiredSkills: [...requiredSkills],
    preferredSkills: [...preferredSkills],
    skills: [...skills],
    qualifications: [...qualifications],
    requiredQualifications: [...requiredQualifications],
    preferredQualifications: [...preferredQualifications],
  };
}

function requiredSkillsForLine(line: string) {
  return extractSkills(line);
}

function extractRequiredExperience(description: string) {
  let currentSection: QualificationKind | undefined;
  for (const rawLine of description.split('\n')) {
    let line = rawLine.trim();
    const colon = line.indexOf(':');
    const heading = sectionHeadingKind(colon >= 0 ? line.slice(0, colon) : line);
    if (heading) {
      currentSection = heading;
      line = colon >= 0 ? line.slice(colon + 1).trim() : '';
    } else if (isNonQualificationSection(line) || /^[A-Z][^.!?]{0,80}:$/.test(line)) currentSection = undefined;
    if (!line) continue;
    const kind = explicitKind(line) ?? currentSection;
    if (kind === 'preferred') continue;
    const experience = line.match(/\b(?:\d+\+?|\d+\s*(?:-|to)\s*\d+)\s+years?(?:['’])?\s+(?:of\s+)?(?:relevant\s+)?experience\b/i);
    if (experience && kind !== 'other' && (kind === 'required' || /\b(required|minimum|at least|must have)\b/i.test(line))) {
      return line.trim();
    }
  }
  return undefined;
}

function extractSeniority(title: string, description: string) {
  const titleMatch = title.match(/\b(intern|junior|entry[- ]level|associate|mid[- ]level|senior|staff|principal|lead|director|manager)\b/i);
  if (titleMatch) return titleMatch[0];
  const descriptionMatch = description.match(/\b(?:seniority|career level)\s*:\s*(intern|junior|entry[- ]level|associate|mid[- ]level|senior|staff|principal|lead|director|manager)\b/i);
  return descriptionMatch?.[1];
}

function extractCompensation(description: string) {
  const currencyCodes = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD'];
  const salaryPattern = /(?:[$€£₹]\s*\d[\d,.]*(?:\s*[kK])?(?:\s*(?:-|–|to)\s*[$€£₹]?\s*\d[\d,.]*(?:\s*[kK])?)?|\b(?:USD|INR|EUR|GBP|CAD|AUD)\s*\d[\d,.]*(?:\s*(?:-|–|to)\s*(?:USD|INR|EUR|GBP|CAD|AUD)?\s*\d[\d,.]*)?)/i;
  for (const line of description.split('\n')) {
    if (!/\b(salary|compensation|pay|wage|hourly|per year|per hour|annual)\b/i.test(line)) continue;
    const match = line.match(salaryPattern);
    if (!match) continue;
    const code = line.match(new RegExp(`\\b(${currencyCodes.join('|')})\\b`, 'i'))?.[1]?.toUpperCase();
    const currency = code
      ?? (match[0].includes('€') ? 'EUR' : match[0].includes('£') ? 'GBP' : match[0].includes('₹') ? 'INR' : undefined);
    return { compensation: line.trim(), currency };
  }
  return undefined;
}

function cleanList(values?: string[]) {
  return values?.map(clean).filter(Boolean).filter((value, index, list) => list.indexOf(value) === index);
}

export function normalizeJob(raw: RawJob, config: CompanySourceConfig, fetchedAt: string): Job | null {
  const title = clean(raw.title);
  const jobUrl = clean(raw.jobUrl);
  const applicationUrl = clean(raw.applicationUrl);
  const description = clean(raw.description);
  const sourceJobId = clean(raw.sourceJobId) || jobUrl || applicationUrl;
  if (!title || (!jobUrl && !applicationUrl) || !sourceJobId) return null;

  const location = clean(raw.location) || clean(labeledValue(description, 'job location|location'));
  const department = clean(raw.department) || clean(labeledValue(description, 'department'));
  const team = clean(raw.team) || clean(labeledValue(description, 'team'));
  const country = clean(raw.country) || clean(labeledValue(description, 'country'));
  const countryCode = clean(raw.countryCode) || clean(labeledValue(description, 'country code'));
  const remoteEligibility = clean(raw.remoteEligibility) || clean(labeledValue(description, 'remote eligibility'));
  const workMode = normalizeWorkMode(clean(raw.workMode), description);
  const employmentType = normalizeEmploymentType(clean(raw.employmentType), title, description);
  const seniority = clean(raw.seniority) || extractSeniority(title, description);
  const requiredExperience = clean(raw.requiredExperience)
    || clean(labeledValue(description, 'required experience|experience requirement'))
    || extractRequiredExperience(description);
  const companyId = clean(raw.companyId) || clean(config.companyId);
  const companyName = clean(raw.companyName) || clean(config.companyName);
  const classified = classifiedDescription(description);
  const extractedCompensation = extractCompensation(description);
  const compensation = clean(raw.compensation) || extractedCompensation?.compensation;
  const currency = clean(raw.currency) || clean(labeledValue(description, 'currency')) || extractedCompensation?.currency;
  const requiredSkills = [...new Set([...(cleanList(raw.requiredSkills) ?? []), ...classified.requiredSkills])];
  const preferredSkills = [...new Set([...(cleanList(raw.preferredSkills) ?? []), ...classified.preferredSkills])]
    .filter((skill) => !requiredSkills.includes(skill));
  const skills = [...new Set([...(cleanList(raw.skills) ?? []), ...classified.skills])]
    .filter((skill) => !requiredSkills.includes(skill) && !preferredSkills.includes(skill));
  const tags = cleanList(raw.tags);
  const qualifications = [...new Set([...(cleanList(raw.qualifications) ?? []), ...classified.qualifications])];
  const requiredQualifications = [...new Set([...(cleanList(raw.requiredQualifications) ?? []), ...classified.requiredQualifications])];
  const preferredQualifications = [...new Set([...(cleanList(raw.preferredQualifications) ?? []), ...classified.preferredQualifications])]
    .filter((qualification) => !requiredQualifications.includes(qualification));
  const searchText = [
    config.source,
    title,
    companyName,
    location,
    country,
    countryCode,
    cleanList(raw.secondaryLocations)?.join(' '),
    description,
    department,
    team,
    workMode,
    remoteEligibility,
    employmentType,
    seniority,
    requiredExperience,
    requiredSkills.join(' '),
    skills.join(' '),
    preferredSkills.join(' '),
    tags?.join(' '),
    qualifications.join(' '),
    requiredQualifications.join(' '),
    preferredQualifications.join(' '),
    compensation,
    currency,
  ].filter(Boolean).join(' ').toLowerCase();
  const canonicalUrl = (applicationUrl || jobUrl).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
  const idSource = clean(raw.sourceJobId) || canonicalUrl || `${companyId}-${title.toLowerCase()}`;
  const sourceName = clean(config.source);
  const sanitizedId = idSource.replace(/[^a-zA-Z0-9_-]/g, '_');
  const id = `${sourceName}_${sanitizedId.length > 120 ? `${sanitizedId.slice(0, 40)}_${hash(idSource)}` : sanitizedId}`;
  return {
    id,
    source: config.source,
    sourceJobId,
    ...(companyId ? { companyId } : {}),
    ...(companyName ? { companyName } : {}),
    title,
    ...(jobUrl ? { jobUrl } : {}),
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(location ? { location } : {}),
    ...(country ? { country } : config.country ? { country: config.country } : {}),
    ...(countryCode ? { countryCode: countryCode.toUpperCase() } : config.countryCode ? { countryCode: config.countryCode } : {}),
    ...(cleanList(raw.secondaryLocations)?.length ? { secondaryLocations: cleanList(raw.secondaryLocations) } : {}),
    description,
    ...(department ? { department } : {}),
    ...(team ? { team } : {}),
    workMode,
    ...(remoteEligibility ? { remoteEligibility } : {}),
    employmentType,
    ...(seniority ? { seniority } : {}),
    ...(requiredExperience ? { requiredExperience } : {}),
    requiredSkills,
    ...(skills.length ? { skills } : {}),
    ...(preferredSkills.length ? { preferredSkills } : {}),
    ...(tags?.length ? { tags } : {}),
    ...(qualifications.length ? { qualifications } : {}),
    ...(requiredQualifications.length ? { requiredQualifications } : {}),
    ...(preferredQualifications.length ? { preferredQualifications } : {}),
    ...(compensation ? { compensation } : {}),
    ...(currency ? { currency } : {}),
    ...(clean(raw.publishedAt) ? { publishedAt: clean(raw.publishedAt) } : {}),
    ...(clean(raw.updatedAt) ? { updatedAt: clean(raw.updatedAt) } : {}),
    fetchedAt,
    isActive: raw.isActive ?? true,
    searchText: searchText.toLowerCase(),
  };
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}
