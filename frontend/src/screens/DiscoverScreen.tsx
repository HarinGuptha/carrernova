import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { matchesSavedPreferences } from '../services/jobPreferenceFilter';
import { getPersonalizedJobsForUser, type RecommendationGenerationStatus } from '../services/supabaseJobs';
import type { CandidatePreferences } from '../types/profile';
import type { Job } from '../types/job';
import { colors, radii, shadows } from '../theme';

type DiscoverScreenProps = {
  userId: string;
  preferences?: CandidatePreferences;
  preferencesLoading?: boolean;
  onProfilePress?: () => void;
};
const filters = ['All', 'Remote', 'Hybrid', 'Onsite', 'Internship'];
type MatchSort = 'normal' | 'high' | 'low';

function recommendationStatusText(status: RecommendationGenerationStatus) {
  if (status === 'queued' || status === 'processing') return 'Your personalized recommendations are being refreshed...';
  if (status === 'failed') return 'We could not refresh your recommendations. Try refreshing from your profile.';
  if (status === 'cancelled') return 'Your recommendations are waiting for an updated profile.';
  return 'No recommendations yet. Save your preferences and reviewed resume skills to get matched jobs.';
}

function formatLabel(value: string) {
  return value === 'unknown' ? 'Not specified' : value.replace(/[-_]/g, ' ');
}

function formatJobDescription(value: string) {
  let decoded = value;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = decoded
      .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
      .replace(/&amp;|&#38;|&#x26;/gi, '&')
      .replace(/&quot;|&#34;|&#x22;/gi, '"')
      .replace(/&#39;|&apos;|&#x27;/gi, "'")
      .replace(/&lt;|&#60;|&#x3C;/gi, '<')
      .replace(/&gt;|&#62;|&#x3E;/gi, '>')
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
    decoded = next;
    if (next === value) break;
    value = next;
  }

  return decoded
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<\s*\/?\s*[a-z][^>]*>/gi, ' ')
    .replace(/\\r\\n|\\n|\\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function JobDetails({ job, onClose }: { job: Job; onClose: () => void }) {
  const description = formatJobDescription(job.description);
  const destinationUrl = job.applicationUrl ?? job.jobUrl;
  return (
    <Modal animationType="slide" onRequestClose={onClose} visible>
      <ScrollView contentContainerStyle={styles.detailsContainer}>
        <Pressable onPress={onClose}><Text style={styles.close}>Close</Text></Pressable>
        <Text style={styles.detailsCompany}>{job.companyName ?? 'Company not listed'}</Text>
        <Text style={styles.detailsTitle}>{job.title}</Text>
        <Text style={styles.detailsMeta}>{job.location ?? 'Location not specified'}{job.country ? `, ${job.country}` : ''} · {formatLabel(job.workMode)} · {formatLabel(job.employmentType)}</Text>
        {job.secondaryLocations?.length ? <Text style={styles.detailsMeta}>Also available: {job.secondaryLocations.join(', ')}</Text> : null}
        {job.remoteEligibility ? <Text style={styles.detailsMeta}>Remote eligibility: {job.remoteEligibility}</Text> : null}
        {job.department ? <Text style={styles.detailsMeta}>{job.department}</Text> : null}
        {job.requiredExperience ? <Text style={styles.detailsMeta}>Required experience: {job.requiredExperience}</Text> : null}
        <Text style={styles.detailsHeading}>Required skills</Text>
        <View style={styles.skillRow}>{job.requiredSkills.length ? job.requiredSkills.map((skill) => <Text key={skill} style={styles.skill}>{skill}</Text>) : <Text style={styles.body}>Not specified</Text>}</View>
        {job.preferredSkills?.length ? <><Text style={styles.detailsHeading}>Preferred skills</Text><Text style={styles.body}>{job.preferredSkills.join(', ')}</Text></> : null}
        {job.requiredQualifications?.length ? <><Text style={styles.detailsHeading}>Required qualifications</Text>{job.requiredQualifications.map((qualification) => <Text key={qualification} style={styles.body}>{qualification}</Text>)}</> : null}
        {job.preferredQualifications?.length ? <><Text style={styles.detailsHeading}>Preferred qualifications</Text>{job.preferredQualifications.map((qualification) => <Text key={qualification} style={styles.body}>{qualification}</Text>)}</> : null}
        {job.matchReasons?.length ? <><Text style={styles.detailsHeading}>Why this matches</Text>{job.matchReasons.map((reason) => <Text key={reason} style={styles.reason}>✓ {reason}</Text>)}</> : null}
        {job.missingSkills?.length ? <><Text style={styles.detailsHeading}>Useful skills to build</Text><Text style={styles.body}>{job.missingSkills.join(', ')}</Text></> : null}
        {job.compensation ? <Text style={styles.detailsMeta}>Compensation: {job.compensation}{job.currency ? ` ${job.currency}` : ''}</Text> : null}
        <Text style={styles.detailsHeading}>About the role</Text>
        <Text style={styles.body}>{description || 'Description not provided by the source.'}</Text>
        <Text style={styles.source}>Source: {job.source}</Text>
        {destinationUrl ? <Pressable onPress={() => void Linking.openURL(destinationUrl)} style={styles.applyButton}><Text style={styles.applyText}>Apply Now</Text></Pressable> : null}
      </ScrollView>
    </Modal>
  );
}

export function DiscoverScreen({ userId, preferences, preferencesLoading = false, onProfilePress }: DiscoverScreenProps) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [recommendationStatus, setRecommendationStatus] = useState<RecommendationGenerationStatus>(null);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(true);
  const [recommendationsError, setRecommendationsError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [matchSort, setMatchSort] = useState<MatchSort>('normal');
  const isMounted = useRef(false);
  const loadMoreLock = useRef(false);

  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    isMounted.current = true;

    const loadRecommendations = async () => {
      try {
        const result = await getPersonalizedJobsForUser(userId, 0);
        if (!active) return;
        setJobs(result.jobs);
        setNextOffset(result.nextOffset);
        setHasMore(result.hasMore);
        setLoadMoreError(false);
        setRecommendationStatus(result.status);
        setFailedSources(result.failedSources);
        setRecommendationsError(false);
        if (result.status === 'queued' || result.status === 'processing') {
          timeout = setTimeout(() => { void loadRecommendations(); }, 4000);
        }
      } catch {
        if (active) setRecommendationsError(true);
      } finally {
        if (active) setRecommendationsLoading(false);
      }
    };

    void loadRecommendations();
    return () => {
      active = false;
      isMounted.current = false;
      if (timeout) clearTimeout(timeout);
    };
  }, [userId]);

  const handleLoadMore = async () => {
    if (!hasMore || loadMoreLock.current || recommendationStatus === 'queued' || recommendationStatus === 'processing') {
      return;
    }

    loadMoreLock.current = true;
    setIsLoadingMore(true);
    setLoadMoreError(false);
    const requestedUserId = userId;
    const offset = nextOffset;
    try {
      const result = await getPersonalizedJobsForUser(requestedUserId, offset);
      if (!isMounted.current) return;
      setJobs((current) => {
        const existingIds = new Set(current.map((job) => job.id));
        return [...current, ...result.jobs.filter((job) => !existingIds.has(job.id))];
      });
      setNextOffset(result.nextOffset);
      setHasMore(result.hasMore);
      setRecommendationStatus(result.status);
      setFailedSources(result.failedSources);
    } catch {
      if (isMounted.current) setLoadMoreError(true);
    } finally {
      loadMoreLock.current = false;
      if (isMounted.current) setIsLoadingMore(false);
    }
  };

  const preferenceMatchedJobs = useMemo(
    () => jobs.filter((job) => matchesSavedPreferences(job, preferences)),
    [jobs, preferences],
  );

  const visibleJobs = useMemo(() => {
    const search = queryText.trim().toLowerCase();
    const filteredJobs = preferenceMatchedJobs.filter((job) => {
      const matchesSearch = !search || job.searchText.toLowerCase().includes(search);
      const matchesFilter = activeFilter === 'All'
        || job.workMode === activeFilter.toLowerCase()
        || (activeFilter === 'Internship' && job.employmentType === 'internship');
      return matchesSearch && matchesFilter;
    });
    if (matchSort === 'normal') return filteredJobs;
    return [...filteredJobs].sort((left, right) => {
      const leftScore = left.matchScore ?? -1;
      const rightScore = right.matchScore ?? -1;
      return matchSort === 'high' ? rightScore - leftScore : leftScore - rightScore;
    });
  }, [activeFilter, matchSort, preferenceMatchedJobs, queryText]);

  const cycleMatchSort = () => {
    setMatchSort((current) => current === 'normal' ? 'high' : current === 'high' ? 'low' : 'normal');
  };

  const matchSortLabel = matchSort === 'high' ? 'Top matches' : matchSort === 'low' ? 'Lowest matches' : 'Match order';

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View><Text style={styles.eyebrow}>OPPORTUNITIES, CURATED</Text><Text style={styles.title}>Discover your edge.</Text></View>
        <Pressable style={styles.avatar} onPress={onProfilePress} accessibilityLabel="Open profile"><Text style={styles.avatarText}>CN</Text></Pressable>
      </View>
      <View style={styles.searchBox}><Text style={styles.searchIcon}>⌕</Text><TextInput value={queryText} onChangeText={setQueryText} placeholder="Search roles, companies, skills" placeholderTextColor="#8D9892" style={styles.searchInput} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filters.map((filter) => <Pressable key={filter} onPress={() => setActiveFilter(filter)} style={[styles.filterChip, activeFilter === filter && styles.activeFilter]}><Text style={[styles.filterText, activeFilter === filter && styles.activeFilterText]}>{filter}</Text></Pressable>)}
      </ScrollView>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Fresh opportunities</Text>
        <View style={styles.sectionActions}>
          <Pressable
            accessibilityLabel={`Sort by match: ${matchSortLabel}`}
            accessibilityHint="Tap for top matches, lowest matches, or normal order"
            onPress={cycleMatchSort}
            style={[styles.matchSortButton, matchSort === 'high' && styles.matchSortHigh, matchSort === 'low' && styles.matchSortLow]}
          >
            <Text style={[styles.matchSortIcon, matchSort === 'high' && styles.matchSortHighText, matchSort === 'low' && styles.matchSortLowText]}>
              {matchSort === 'high' ? '↑' : matchSort === 'low' ? '↓' : '↕'}
            </Text>
            <Text style={[styles.matchSortText, matchSort === 'high' && styles.matchSortHighText, matchSort === 'low' && styles.matchSortLowText]}>
              {matchSortLabel}
            </Text>
          </Pressable>
          <Text style={styles.sectionMeta}>{visibleJobs.length} roles</Text>
        </View>
      </View>
      {preferencesLoading || recommendationsLoading ? <View style={styles.state}><ActivityIndicator color={colors.primary} /><Text style={styles.stateText}>Loading your personalized recommendations...</Text></View> : null}
      {!preferencesLoading && !recommendationsLoading && recommendationsError ? <View style={styles.state}><Text style={styles.stateText}>We could not load your recommendations. Please try again later.</Text></View> : null}
      {!preferencesLoading && !recommendationsLoading && !recommendationsError && (recommendationStatus === 'queued' || recommendationStatus === 'processing') ? <View style={styles.state}><Text style={styles.stateText}>{recommendationStatusText(recommendationStatus)}</Text></View> : null}
      {!preferencesLoading && !recommendationsLoading && !recommendationsError && recommendationStatus === 'failed' && jobs.length > 0 ? <View style={styles.state}><Text style={styles.stateText}>The refresh failed. Your previous recommendations are still shown; try Refresh again.</Text></View> : null}
      {!preferencesLoading && !recommendationsLoading && !recommendationsError && failedSources.length > 0 ? <View style={styles.state}><Text style={styles.stateText}>Some job sources did not respond. Results may be incomplete, and older matching results were retained.</Text></View> : null}
      {!preferencesLoading && !recommendationsLoading && !recommendationsError && !jobs.length && recommendationStatus !== 'queued' && recommendationStatus !== 'processing' ? <View style={styles.state}><Text style={styles.stateText}>{recommendationStatusText(recommendationStatus)}</Text></View> : null}
      {!preferencesLoading && visibleJobs.map((job) => <Pressable key={job.id} onPress={() => setSelectedJob(job)} style={styles.jobCard}>
        <View style={styles.companyMark}><Text style={styles.companyInitial}>{job.companyName?.[0] ?? 'J'}</Text></View>
        <View style={styles.cardTitleRow}><View style={styles.cardTitleCopy}><Text style={styles.company}>{job.companyName ?? 'Company not listed'}</Text><Text style={styles.role}>{job.title}</Text></View>{typeof job.matchScore === 'number' ? <Text style={styles.matchScore}>{job.matchScore}% match</Text> : null}</View>
        <Text style={styles.meta}>{job.location ?? 'Location not specified'}{job.country ? `, ${job.country}` : ''} · {formatLabel(job.workMode)}</Text>
        <View style={styles.tagRow}>{job.requiredSkills.slice(0, 4).map((skill) => <Text key={skill} style={styles.tag}>{skill}</Text>)}</View>
        <Text style={styles.viewButtonText}>View job →</Text>
      </Pressable>)}
      {!preferencesLoading && hasMore && recommendationStatus !== 'queued' && recommendationStatus !== 'processing' ? (
        <View style={styles.pagination}>
          {loadMoreError ? <Text style={styles.paginationError}>More recommendations could not be loaded. Try again.</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={isLoadingMore}
            onPress={() => { void handleLoadMore(); }}
            style={styles.loadMoreButton}
          >
            {isLoadingMore
              ? <ActivityIndicator color={colors.primary} />
              : <Text style={styles.loadMoreText}>{loadMoreError ? 'Retry loading more' : 'Load more opportunities'}</Text>}
          </Pressable>
        </View>
      ) : null}
      {selectedJob ? <JobDetails job={selectedJob} onClose={() => setSelectedJob(null)} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.background, paddingBottom: 112, paddingHorizontal: 20 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 21, paddingTop: 16 },
  eyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginBottom: 7 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', letterSpacing: -0.7 },
  avatar: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 22, height: 43, justifyContent: 'center', width: 43 },
  avatarText: { color: colors.inkOnPrimary, fontSize: 13, fontWeight: '800' },
  searchBox: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, flexDirection: 'row', height: 51, paddingHorizontal: 14, ...shadows.card },
  searchIcon: { color: colors.primary, fontSize: 25, marginRight: 9 },
  searchInput: { color: colors.text, flex: 1, fontSize: 13 },
  filterRow: { gap: 8, paddingBottom: 25, paddingTop: 13 },
  filterChip: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 15, paddingVertical: 9 },
  activeFilter: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { color: colors.muted, fontSize: 11, fontWeight: '800' },
  activeFilterText: { color: colors.inkOnPrimary },
  sectionHeader: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 13 },
  sectionActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  matchSortButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, flexDirection: 'row', paddingHorizontal: 9, paddingVertical: 6 },
  matchSortHigh: { backgroundColor: colors.successSoft, borderColor: colors.success },
  matchSortLow: { backgroundColor: colors.errorSoft, borderColor: colors.error },
  matchSortIcon: { color: colors.muted, fontSize: 14, fontWeight: '900', marginRight: 4 },
  matchSortText: { color: colors.muted, fontSize: 9, fontWeight: '800' },
  matchSortHighText: { color: colors.success },
  matchSortLowText: { color: colors.error },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  sectionMeta: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  jobCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 12, padding: 16, ...shadows.card },
  companyMark: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 11, height: 43, justifyContent: 'center', marginBottom: 10, width: 43 },
  companyInitial: { color: colors.primaryDark, fontSize: 19, fontWeight: '900' },
  company: { color: colors.muted, fontSize: 11, fontWeight: '700', marginBottom: 4 },
  role: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 8 },
  cardTitleRow: { flexDirection: 'row', justifyContent: 'space-between' },
  cardTitleCopy: { flex: 1 },
  matchScore: { color: colors.primaryDark, fontSize: 11, fontWeight: '800', marginLeft: 8 },
  meta: { color: colors.subtle, fontSize: 11, marginBottom: 12 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  tag: { backgroundColor: colors.softPrimary, borderRadius: radii.pill, color: colors.primaryDark, fontSize: 10, paddingHorizontal: 8, paddingVertical: 5 },
  viewButtonText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  state: { alignItems: 'center', paddingVertical: 35 },
  stateText: { color: colors.muted, fontSize: 13, marginTop: 10, textAlign: 'center' },
  retry: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', marginTop: 12 },
  emptyState: { color: colors.muted, fontSize: 13, paddingVertical: 35, textAlign: 'center' },
  pagination: { alignItems: 'center', paddingBottom: 24, paddingTop: 4 },
  paginationError: { color: colors.error, fontSize: 12, marginBottom: 8, textAlign: 'center' },
  loadMoreButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, minHeight: 42, justifyContent: 'center', paddingHorizontal: 18 },
  loadMoreText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  detailsContainer: { backgroundColor: colors.background, flexGrow: 1, padding: 24 },
  close: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', marginBottom: 35 },
  detailsCompany: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  detailsTitle: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 8 },
  detailsMeta: { color: colors.muted, fontSize: 13, marginTop: 12 },
  detailsHeading: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 28, marginBottom: 12 },
  skillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skill: { backgroundColor: colors.softPrimary, borderRadius: radii.pill, color: colors.primaryDark, fontSize: 11, paddingHorizontal: 10, paddingVertical: 7 },
  body: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  reason: { color: colors.muted, fontSize: 13, lineHeight: 22 },
  source: { color: colors.subtle, fontSize: 11, marginTop: 24 },
  applyButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.sm, marginTop: 28, padding: 16 },
  applyText: { color: colors.inkOnPrimary, fontSize: 14, fontWeight: '800' },
});
