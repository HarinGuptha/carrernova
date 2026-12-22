import { companySources } from './companies';
import { fetchAshbyJobs } from './ashby';
import { fetchGreenhouseJobs } from './greenhouse';
import { fetchLeverJobs } from './lever';
import { normalizeJob } from './normalize';
import { fetchExternalJobs } from './external';
import { fetchJobsForceIndiaJobs, type IndiaSearchCriteria } from './jobsforceindia';
import { fetchSupplementalJobs } from './supplemental';
import type { CompanySourceConfig, Job, RawJob } from './types';

async function fetchSource(config: CompanySourceConfig): Promise<RawJob[]> {
  if (config.source === 'greenhouse') return fetchGreenhouseJobs(config);
  if (config.source === 'lever') return fetchLeverJobs(config);
  return fetchAshbyJobs(config);
}

export async function fetchConfiguredJobs(indiaCriteria?: IndiaSearchCriteria) {
  const fetchedAt = new Date().toISOString();
  const jobs = new Map<string, Job>();
  const jobsByApplicationUrl = new Map<string, Job>();
  const failures: string[] = [];
  const successfulSources: string[] = [];
  const addJob = (job: Job) => {
    if (!job.isActive) return;
    const url = job.applicationUrl ?? job.jobUrl;
    if (!url) return;
    const canonicalUrl = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
    const existing = jobsByApplicationUrl.get(canonicalUrl);
    if (existing && existing.description.length >= job.description.length) return;
    if (existing) jobs.delete(existing.id);
    jobsByApplicationUrl.set(canonicalUrl, job);
    jobs.set(job.id, job);
  };

  for (const config of companySources.filter((item) => item.enabled && item.boardIdentifier && item.verified !== false)) {
    const sourceLabel = `${config.source}:${config.companyId}`;
    console.log(`[Jobs] fetching source: ${sourceLabel}`);
    try {
      const sourceJobs = await fetchSource(config);
      successfulSources.push(sourceLabel);
      console.log(`[Jobs] source fetched: ${sourceLabel}: ${sourceJobs.length}`);
      let normalizedCount = 0;
      for (const rawJob of sourceJobs) {
        const job = normalizeJob(rawJob, config, fetchedAt);
        if (job) {
          addJob(job);
          normalizedCount += 1;
        }

      }
      console.log(`[Jobs] source normalized: ${sourceLabel}: ${normalizedCount}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown source error';
      failures.push(`${config.source}:${config.companyId}`);
      console.error(`[Jobs] source failed: ${sourceLabel}: ${message}`);
    }
  }

  const externalSources = ['himalayas', 'remoteok', 'jobicy', 'remotive'] as const;
  for (const source of externalSources) {
    try {
      const sourceJobs = await fetchExternalJobs(source);
      successfulSources.push(source);
      console.log(`[Jobs] source fetched: ${source}: ${sourceJobs.length}`);
      let normalizedCount = 0;
      for (const rawJob of sourceJobs) {
        const job = normalizeJob(rawJob, {
          companyId: rawJob.companyId,
          companyName: rawJob.companyName,
          source,
          boardIdentifier: source,
          enabled: true,
          verified: true,
        }, fetchedAt);
        if (job) {
          addJob(job);
          normalizedCount += 1;
        }
      }
      console.log(`[Jobs] source normalized: ${source}: ${normalizedCount}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown source error';
      failures.push(source);
      console.error(`[Jobs] source failed: ${source}: ${message}`);
    }
  }

  if (indiaCriteria) {
    try {
      const sourceJobs = await fetchJobsForceIndiaJobs(indiaCriteria);
      successfulSources.push('jobsforceindia');
      let normalizedCount = 0;
      for (const rawJob of sourceJobs) {
        const job = normalizeJob(rawJob, {
          companyId: rawJob.companyId,
          companyName: rawJob.companyName,
          source: 'jobsforceindia',
          boardIdentifier: 'jobsforceindia',
          enabled: true,
          verified: true,
        }, fetchedAt);
        if (job) {
          addJob(job);
          normalizedCount += 1;
        }

      }
      console.log(`[Jobs] jobsforceindia normalized: ${normalizedCount}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown source error';
      failures.push('jobsforceindia');
      console.error(`[Jobs] source failed: jobsforceindia: ${message}`);
    }

    const supplementalSources = ['activevacancies', '101careers', 'egig', 'remoshift'] as const;
    for (const source of supplementalSources) {
      try {
        const sourceJobs = await fetchSupplementalJobs(source, indiaCriteria);
        successfulSources.push(source);
        console.log(`[Jobs] source fetched: ${source}: ${sourceJobs.length}`);
        let sourceNormalizedCount = 0;
        for (const rawJob of sourceJobs) {
          const job = normalizeJob(rawJob, {
            companyId: rawJob.companyId,
            companyName: rawJob.companyName,
            source,
            boardIdentifier: source,
            enabled: true,
            verified: true,
          }, fetchedAt);
          if (job) {
            addJob(job);
            sourceNormalizedCount += 1;
          }
        }
        console.log(`[Jobs] source normalized: ${source}: ${sourceNormalizedCount}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown source error';
        failures.push(source);
        console.error(`[Jobs] source failed: ${source}: ${message}`);
      }
    }
  }

  const jobList = [...jobs.values()];
  console.log(`[Jobs] all sources fetched: total=${jobList.length}`);
  return { jobs: jobList, failures, successfulSources };
}
