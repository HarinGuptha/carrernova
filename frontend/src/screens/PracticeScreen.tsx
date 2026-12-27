import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getLearningPlan } from '../services/supabaseLearning';
import {
  getPracticeProgress,
  getRecommendedCodeforcesProblems,
  getUpcomingCodeforcesContests,
  savePracticeProgress,
  type CodeforcesContest,
  type CodeforcesProblem,
  type PracticePlatform,
  type PracticeStatus,
} from '../services/codingPractice';
import type { PersonalizedLearningPlan } from '../types/learning';
import { colors, radii, shadows } from '../theme';

type PracticeScreenProps = {
  userId: string;
};

const statusChoices: { value: PracticeStatus; label: string }[] = [
  { value: 'not_started', label: 'New' },
  { value: 'attempted', label: 'Tried' },
  { value: 'solved', label: 'Solved' },
  { value: 'needs_revision', label: 'Review' },
];

const platforms: { name: string; detail: string; url: string }[] = [
  { name: 'LeetCode', detail: 'Daily challenge and DSA', url: 'https://leetcode.com/problemset/' },
  { name: 'Codeforces', detail: 'Contests and problemset', url: 'https://codeforces.com/problemset' },
  { name: 'CodeChef', detail: 'Practice and contests', url: 'https://www.codechef.com/contests' },
  { name: 'HackerRank', detail: 'SQL and language tracks', url: 'https://www.hackerrank.com/domains/sql' },
  { name: 'SQLBolt', detail: 'Interactive SQL lessons', url: 'https://sqlbolt.com/' },
];

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function platformForSkill(skill: string, category: string): PracticePlatform {
  if (/sql|database/i.test(`${skill} ${category}`)) return 'sqlbolt';
  if (/data structures|algorithm/i.test(`${skill} ${category}`)) return 'leetcode';
  return 'hackerrank';
}

function practiceUrl(platform: PracticePlatform) {
  const urls: Record<PracticePlatform, string> = {
    leetcode: 'https://leetcode.com/problemset/',
    codeforces: 'https://codeforces.com/problemset',
    codechef: 'https://www.codechef.com/practice',
    hackerrank: 'https://www.hackerrank.com/skills-directory',
    sqlbolt: 'https://sqlbolt.com/',
  };
  return urls[platform];
}

export function PracticeScreen({ userId }: PracticeScreenProps) {
  const [plan, setPlan] = useState<PersonalizedLearningPlan | null>(null);
  const [progress, setProgress] = useState<Record<string, PracticeStatus>>({});
  const [contests, setContests] = useState<CodeforcesContest[]>([]);
  const [recommendedProblems, setRecommendedProblems] = useState<CodeforcesProblem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshingContests, setIsRefreshingContests] = useState(true);
  const [isLoadingProblems, setIsLoadingProblems] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [contestError, setContestError] = useState<string | null>(null);
  const [problemError, setProblemError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const todayKey = useMemo(() => localDateKey(new Date()), []);

  const loadContests = useCallback(async () => {
    setIsRefreshingContests(true);
    setContestError(null);
    try {
      setContests(await getUpcomingCodeforcesContests(true));
    } catch (error) {
      setContestError(error instanceof Error ? error.message : 'Unable to load Codeforces contests.');
    } finally {
      setIsRefreshingContests(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      getLearningPlan(userId),
      getPracticeProgress(userId),
    ]).then(([planResult, progressResult]) => {
      if (!active) return;
      setLoadError(null);
      setPlan(planResult.status === 'fulfilled' ? planResult.value : null);
      setProgress(progressResult.status === 'fulfilled'
        ? Object.fromEntries(progressResult.value.map((item) => [`${item.platform}:${item.problemId}`, item.status]))
        : {});
      if (planResult.status === 'rejected') {
        setLoadError(planResult.reason instanceof Error ? planResult.reason.message : 'Unable to load your learning plan.');
      }
      if (progressResult.status === 'rejected') {
        setLoadError(progressResult.reason instanceof Error ? progressResult.reason.message : 'Unable to load your practice progress.');
      }
      if (planResult.status === 'fulfilled' && planResult.value) {
        const completedProblemIds = progressResult.status === 'fulfilled'
          ? progressResult.value
            .filter((item) => item.platform === 'codeforces' && item.status === 'solved')
            .map((item) => item.problemId)
          : [];
        const weakSkills = planResult.value.gapAnalysis.skills
          .filter((skill) => skill.proficiency !== 'acquired')
          .map((skill) => skill.name);
        getRecommendedCodeforcesProblems(
          weakSkills,
          planResult.value.gapAnalysis.readiness,
          completedProblemIds,
        ).then((problems) => {
          if (active) setRecommendedProblems(problems);
        }).catch((error: unknown) => {
          if (active) setProblemError(error instanceof Error ? error.message : 'Unable to load Codeforces problem recommendations.');
        }).finally(() => {
          if (active) setIsLoadingProblems(false);
        });
      } else {
        setIsLoadingProblems(false);
      }
      setIsLoading(false);
    });
    getUpcomingCodeforcesContests()
      .then((nextContests) => {
        if (active) setContests(nextContests);
      })
      .catch((error: unknown) => {
        if (active) setContestError(error instanceof Error ? error.message : 'Unable to load Codeforces contests.');
      })
      .finally(() => {
        if (active) setIsRefreshingContests(false);
      });
    return () => { active = false; };
  }, [userId]);

  const openUrl = async (url: string) => {
    setLinkError(null);
    try {
      await Linking.openURL(url);
    } catch {
      setLinkError('This link could not be opened on this device.');
    }
  };

  const updateStatus = async (platform: PracticePlatform, problemId: string, status: PracticeStatus) => {
    const key = `${platform}:${problemId}`;
    setSavingKey(key);
    setLoadError(null);
    try {
      await savePracticeProgress(userId, platform, problemId, status);
      setProgress((current) => ({ ...current, [key]: status }));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to save practice progress.');
    } finally {
      setSavingKey(null);
    }
  };

  const practiceSkills = (plan?.gapAnalysis.skills ?? [])
    .filter((skill) => skill.proficiency !== 'acquired')
    .slice(0, 4);
  const solvedCount = Object.values(progress).filter((status) => status === 'solved').length;
  const attemptedCount = Object.values(progress).filter((status) => status === 'attempted').length;
  const visibleRecommendedProblems = recommendedProblems
    .filter((problem) => progress[`codeforces:${problem.id}`] !== 'solved')
    .slice(0, 5);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.loadingText}>Preparing your practice center...</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>SMALL STEPS, REAL PROGRESS</Text>
          <Text style={styles.title}>Daily Practice</Text>
          <Text style={styles.subtitle}>{plan ? `Focus for ${plan.targetRole}` : 'Build consistency across coding platforms'}</Text>
        </View>
        <Pressable style={styles.refreshButton} onPress={() => void loadContests()} disabled={isRefreshingContests}>
          <Text style={styles.refreshText}>{isRefreshingContests ? 'Updating' : 'Refresh'}</Text>
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.stat}><Text style={styles.statValue}>{solvedCount}</Text><Text style={styles.statLabel}>self-reported solved</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statValue}>{attemptedCount}</Text><Text style={styles.statLabel}>attempted</Text></View>
        <View style={styles.statDivider} />
        <View style={styles.stat}><Text style={styles.statValue}>{practiceSkills.length}</Text><Text style={styles.statLabel}>priority skills</Text></View>
      </View>

      <View style={styles.dailyCard}>
        <View style={styles.dailyCopy}>
          <Text style={styles.cardKicker}>TODAY · {todayKey}</Text>
          <Text style={styles.dailyTitle}>LeetCode Daily Challenge</Text>
          <Text style={styles.dailyDescription}>Open LeetCode’s official problemset and choose its daily challenge. CareerNova does not guess the problem title or difficulty.</Text>
          <Pressable style={styles.dailyButton} onPress={() => void openUrl('https://leetcode.com/problemset/')}>
            <Text style={styles.dailyButtonText}>Open LeetCode</Text>
            <Text style={styles.dailyArrow}>↗</Text>
          </Pressable>
        </View>
        <Text style={styles.dailyIcon}>⌘</Text>
      </View>
      <PracticeStatusControl
        platform="leetcode"
        problemId={`daily:${todayKey}`}
        progress={progress}
        savingKey={savingKey}
        onUpdate={updateStatus}
      />

      <View style={styles.sectionHeader}>
        <View><Text style={styles.sectionTitle}>Upcoming Codeforces contests</Text><Text style={styles.sectionSubtitle}>Live data from the official Codeforces API</Text></View>
      </View>
      {contestError ? (
        <View style={styles.noticeCard}>
          <Text style={styles.noticeText}>{contestError} You can still browse Codeforces directly.</Text>
          <Pressable onPress={() => void loadContests()}><Text style={styles.inlineAction}>Retry</Text></Pressable>
        </View>
      ) : contests.length ? contests.map((contest) => (
        <View key={contest.id} style={styles.contestCard}>
          <View style={styles.contestCopy}>
            <Text style={styles.contestName}>{contest.name}</Text>
            <Text style={styles.contestMeta}>{new Date(contest.startTime).toLocaleString()} · {contest.durationMinutes} min</Text>
          </View>
          <Pressable style={styles.contestButton} onPress={() => void openUrl(contest.url)}>
            <Text style={styles.contestButtonText}>Details</Text>
          </Pressable>
        </View>
      )) : !contestError ? (
        <View style={styles.emptyCard}><Text style={styles.emptyText}>No upcoming contests were returned by Codeforces.</Text></View>
      ) : null}

      <View style={styles.sectionHeader}>
        <View><Text style={styles.sectionTitle}>Recommended problems</Text><Text style={styles.sectionSubtitle}>Official Codeforces problems matched to your current readiness</Text></View>
      </View>
      {isLoadingProblems ? (
        <View style={styles.emptyCard}><ActivityIndicator color={colors.primary} /><Text style={[styles.emptyText, styles.problemLoadingText]}>Finding suitable problems...</Text></View>
      ) : problemError ? (
        <View style={styles.noticeCard}>
          <Text style={styles.noticeText}>{problemError} You can still browse the problemset directly.</Text>
          <Pressable onPress={() => void openUrl('https://codeforces.com/problemset')}><Text style={styles.inlineAction}>Open problemset</Text></Pressable>
        </View>
      ) : !plan ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>Create your roadmap first to get Codeforces problem recommendations matched to your current readiness.</Text>
        </View>
      ) : visibleRecommendedProblems.length ? visibleRecommendedProblems.map((problem) => (
        <View key={problem.id} style={styles.focusCard}>
          <View style={styles.focusTop}>
            <View style={styles.focusCopy}>
              <Text style={styles.focusSkill}>{problem.name}</Text>
              <Text style={styles.focusMeta}>
                {problem.rating === null ? 'UNRATED' : `RATING ${problem.rating}`}
                {problem.tags.length ? ` · ${problem.tags.slice(0, 3).join(' · ')}` : ''}
              </Text>
            </View>
            <Pressable style={styles.focusButton} onPress={() => void openUrl(problem.url)}>
              <Text style={styles.focusButtonText}>Solve ↗</Text>
            </Pressable>
          </View>
          <PracticeStatusControl
            platform="codeforces"
            problemId={problem.id}
            progress={progress}
            savingKey={savingKey}
            onUpdate={updateStatus}
          />
        </View>
      )) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            {recommendedProblems.length ? 'You marked these recommendations solved. Browse more official problems for continued practice.' : 'No matching rated problems are available right now. Try the official Codeforces problemset.'}
          </Text>
          <Pressable onPress={() => void openUrl('https://codeforces.com/problemset')}><Text style={styles.inlineAction}>Open problemset</Text></Pressable>
        </View>
      )}

      <View style={styles.sectionHeader}>
        <View><Text style={styles.sectionTitle}>Your practice focus</Text><Text style={styles.sectionSubtitle}>Based on your saved resume evidence and job gaps</Text></View>
      </View>
      {practiceSkills.length ? practiceSkills.map((skill) => {
        const platform = platformForSkill(skill.name, skill.category);
        const problemId = `focus:${skill.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        return (
          <View key={skill.name} style={styles.focusCard}>
            <View style={styles.focusTop}>
              <View style={styles.focusCopy}>
                <Text style={styles.focusSkill}>{skill.name}</Text>
                <Text style={styles.focusMeta}>{skill.priority.toUpperCase()} PRIORITY · {skill.proficiency} · {skill.category}</Text>
              </View>
              <Pressable style={styles.focusButton} onPress={() => void openUrl(practiceUrl(platform))}>
                <Text style={styles.focusButtonText}>Practice ↗</Text>
              </Pressable>
            </View>
            <PracticeStatusControl
              platform={platform}
              problemId={problemId}
              progress={progress}
              savingKey={savingKey}
              onUpdate={updateStatus}
            />
          </View>
        );
      }) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>{plan ? 'No open skill gaps found' : 'Personalization needs a roadmap'}</Text>
          <Text style={styles.emptyText}>{plan ? 'Your current target skills are marked acquired. Use the platform links below for revision.' : 'Create your roadmap first to get practice recommendations tailored to your profile.'}</Text>
        </View>
      )}

      <View style={styles.sectionHeader}>
        <View><Text style={styles.sectionTitle}>Coding platforms</Text><Text style={styles.sectionSubtitle}>Current content opens on each provider’s site</Text></View>
      </View>
      {platforms.map((platform) => (
        <Pressable key={platform.name} style={styles.platformCard} onPress={() => void openUrl(platform.url)}>
          <View style={styles.platformIcon}><Text style={styles.platformIconText}>{platform.name.slice(0, 1)}</Text></View>
          <View style={styles.platformCopy}><Text style={styles.platformName}>{platform.name}</Text><Text style={styles.platformDetail}>{platform.detail}</Text></View>
          <Text style={styles.platformArrow}>↗</Text>
        </Pressable>
      ))}

      <View style={styles.providerNote}>
        <Text style={styles.providerNoteTitle}>Progress is self-reported</Text>
        <Text style={styles.providerNoteBody}>CareerNova does not connect to your external accounts. “Solved” and “attempted” reflect the status you choose here, not a verified provider submission. CodeChef contest details open on CodeChef because no official public contest API is configured.</Text>
      </View>
      {loadError ? <Text style={styles.errorText}>{loadError}</Text> : null}
      {linkError ? <Text style={styles.errorText}>{linkError}</Text> : null}
    </ScrollView>
  );
}

type PracticeStatusControlProps = {
  platform: PracticePlatform;
  problemId: string;
  progress: Record<string, PracticeStatus>;
  savingKey: string | null;
  onUpdate: (platform: PracticePlatform, problemId: string, status: PracticeStatus) => void;
};

function PracticeStatusControl({ platform, problemId, progress, savingKey, onUpdate }: PracticeStatusControlProps) {
  const key = `${platform}:${problemId}`;
  const currentStatus = progress[key] ?? 'not_started';
  return (
    <View style={styles.statusArea}>
      <Text style={styles.statusHint}>Your status</Text>
      <View style={styles.statusRow}>
        {statusChoices.map((choice) => (
          <Pressable
            key={choice.value}
            disabled={savingKey === key}
            onPress={() => onUpdate(platform, problemId, choice.value)}
            style={[styles.statusButton, currentStatus === choice.value && styles.statusButtonActive]}
          >
            <Text style={[styles.statusButtonText, currentStatus === choice.value && styles.statusButtonTextActive]}>{choice.label}</Text>
          </Pressable>
        ))}
        {savingKey === key ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.background, paddingHorizontal: 18, paddingBottom: 112 },
  loading: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  loadingText: { color: colors.muted, fontSize: 12, marginTop: 10 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 17, paddingTop: 16 },
  headerCopy: { flex: 1, paddingRight: 8 },
  eyebrow: { color: colors.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1.3, marginBottom: 5 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: colors.muted, fontSize: 10, marginTop: 4 },
  refreshButton: { borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  refreshText: { color: colors.primary, fontSize: 10, fontWeight: '800' },
  statsRow: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-around', minHeight: 72, ...shadows.card },
  stat: { alignItems: 'center', flex: 1, paddingHorizontal: 3 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 8, marginTop: 3, textAlign: 'center' },
  statDivider: { backgroundColor: colors.border, height: 31, width: 1 },
  dailyCard: { backgroundColor: colors.primaryDark, borderRadius: radii.lg, flexDirection: 'row', marginTop: 13, overflow: 'hidden', padding: 17, ...shadows.card },
  dailyCopy: { flex: 1 },
  cardKicker: { color: '#C5C6FF', fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  dailyTitle: { color: colors.inkOnPrimary, fontSize: 18, fontWeight: '800', marginTop: 8 },
  dailyDescription: { color: '#E0E1FF', fontSize: 10, lineHeight: 15, marginTop: 6 },
  dailyButton: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: colors.surface, borderRadius: radii.sm, flexDirection: 'row', marginTop: 12, paddingHorizontal: 12, paddingVertical: 9 },
  dailyButtonText: { color: colors.primaryDark, fontSize: 10, fontWeight: '800' },
  dailyArrow: { color: colors.primaryDark, fontSize: 14, marginLeft: 8 },
  dailyIcon: { color: '#8D8EED', fontSize: 31, fontWeight: '800', marginLeft: 8, marginTop: 12 },
  sectionHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 9, marginTop: 23 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  sectionSubtitle: { color: colors.muted, fontSize: 9, marginTop: 3 },
  noticeCard: { backgroundColor: colors.warningSoft, borderRadius: radii.md, padding: 13 },
  noticeText: { color: colors.secondaryText, fontSize: 10, lineHeight: 15 },
  inlineAction: { color: colors.primary, fontSize: 10, fontWeight: '800', marginTop: 8 },
  contestCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 8, padding: 12 },
  contestCopy: { flex: 1, paddingRight: 8 },
  contestName: { color: colors.text, fontSize: 11, fontWeight: '800' },
  contestMeta: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 4 },
  contestButton: { backgroundColor: colors.softPrimary, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 8 },
  contestButtonText: { color: colors.primary, fontSize: 9, fontWeight: '800' },
  emptyCard: { alignItems: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, padding: 14 },
  emptyTitle: { color: colors.text, fontSize: 12, fontWeight: '800', marginBottom: 5 },
  emptyText: { color: colors.muted, fontSize: 10, lineHeight: 15 },
  problemLoadingText: { marginTop: 8 },
  focusCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 9, padding: 12 },
  focusTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  focusCopy: { flex: 1, paddingRight: 8 },
  focusSkill: { color: colors.text, fontSize: 13, fontWeight: '800' },
  focusMeta: { color: colors.muted, fontSize: 8, letterSpacing: 0.3, marginTop: 4 },
  focusButton: { backgroundColor: colors.softPrimary, borderRadius: radii.sm, paddingHorizontal: 9, paddingVertical: 8 },
  focusButtonText: { color: colors.primary, fontSize: 9, fontWeight: '800' },
  statusArea: { marginTop: 10 },
  statusHint: { color: colors.muted, fontSize: 8, fontWeight: '700', marginBottom: 5 },
  statusRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  statusButton: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 6 },
  statusButtonActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  statusButtonText: { color: colors.secondaryText, fontSize: 8, fontWeight: '700' },
  statusButtonTextActive: { color: colors.inkOnPrimary },
  platformCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 8, padding: 11 },
  platformIcon: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 10, height: 34, justifyContent: 'center', marginRight: 10, width: 34 },
  platformIconText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  platformCopy: { flex: 1 },
  platformName: { color: colors.text, fontSize: 11, fontWeight: '800' },
  platformDetail: { color: colors.muted, fontSize: 9, marginTop: 3 },
  platformArrow: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  providerNote: { backgroundColor: colors.softPrimary, borderRadius: radii.md, marginTop: 8, padding: 13 },
  providerNoteTitle: { color: colors.primaryDark, fontSize: 10, fontWeight: '800' },
  providerNoteBody: { color: colors.secondaryText, fontSize: 9, lineHeight: 14, marginTop: 5 },
  errorText: { color: colors.error, fontSize: 10, lineHeight: 15, marginTop: 9 },
});
