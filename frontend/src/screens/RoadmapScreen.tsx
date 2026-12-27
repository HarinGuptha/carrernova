import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  askLearningAssistant,
  getAssistantResponse,
  getLearningPlan,
  getLearningPlanStatus,
  requestLearningPlanGeneration,
} from '../services/supabaseLearning';
import type { LearningAssistantResponse, PersonalizedLearningPlan } from '../types/learning';
import { colors, radii, shadows } from '../theme';

type RoadmapScreenProps = {
  userId: string;
};

export function RoadmapScreen({ userId }: RoadmapScreenProps) {
  const [plan, setPlan] = useState<PersonalizedLearningPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [assistant, setAssistant] = useState<LearningAssistantResponse | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [expandedPhase, setExpandedPhase] = useState(0);

  useEffect(() => {
    let active = true;
    getLearningPlan(userId)
      .then((savedPlan) => {
        if (active) setPlan(savedPlan);
      })
      .catch((loadError: Error) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    if (!generating) return;
    let active = true;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      Promise.all([getLearningPlan(userId), getLearningPlanStatus(userId)])
        .then(([nextPlan, status]) => {
          if (!active) return;
          if (nextPlan) {
            setPlan(nextPlan);
            setGenerating(false);
          } else if (status === 'failed' || attempts >= 30) {
            setGenerating(false);
            setError(status === 'failed' ? 'Learning plan generation failed. Please retry.' : 'Plan generation is taking longer than expected.');
          }
        })
        .catch((statusError: Error) => {
          if (active) {
            setGenerating(false);
            setError(statusError.message);
          }
        });
    }, 2000);
    return () => { active = false; clearInterval(timer); };
  }, [generating, userId]);

  const generate = async () => {
    setError(null);
    setGenerating(true);
    try {
      await requestLearningPlanGeneration();
    } catch (generationError) {
      setGenerating(false);
      setError(generationError instanceof Error ? generationError.message : 'Unable to generate your roadmap.');
    }
  };

  const submitQuestion = async () => {
    if (!question.trim()) return;
    setAssistantLoading(true);
    setError(null);
    try {
      const jobId = await askLearningAssistant(question.trim());
      let attempts = 0;
      const poll = setInterval(() => {
        attempts += 1;
        void getAssistantResponse(jobId)
          .then((result) => {
            if (result.response) {
              clearInterval(poll);
              setAssistant(result.response);
              setAssistantLoading(false);
            } else if (result.status === 'failed' || attempts >= 30) {
              clearInterval(poll);
              setAssistantLoading(false);
              setError(result.status === 'failed' ? 'The learning assistant could not answer that question.' : 'The assistant is taking longer than expected.');
            }
          })
          .catch((assistantError: Error) => {
            clearInterval(poll);
            setAssistantLoading(false);
            setError(assistantError.message);
          });
      }, 2000);
    } catch (assistantError) {
      setAssistantLoading(false);
      setError(assistantError instanceof Error ? assistantError.message : 'Unable to ask the learning assistant.');
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.centerText}>Loading your learning plan...</Text>
      </View>
    );
  }

  if (!plan) {
    return (
      <ScrollView contentContainerStyle={styles.emptyContainer}>
        <View style={styles.emptyCard}>
          <Text style={styles.emptyEyebrow}>PERSONALIZED LEARNING</Text>
          <Text style={styles.emptyTitle}>Turn your resume and target roles into a practical roadmap.</Text>
          <Text style={styles.emptyBody}>CareerNova compares your reviewed profile with M7 job requirements, estimates evidence-aware gaps, and creates a phased plan.</Text>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <Pressable style={styles.primaryButton} disabled={generating} onPress={() => void generate()}>
            {generating ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Build my learning roadmap</Text>}
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const gap = plan.gapAnalysis;
  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>YOUR JOB-READY PLAN</Text>
          <Text style={styles.title}>Learning Roadmap</Text>
          <Text style={styles.subtitle}>{plan.targetRole}</Text>
        </View>
        <Pressable style={styles.refreshButton} onPress={() => void generate()} disabled={generating}>
          <Text style={styles.refreshText}>{generating ? 'Updating...' : 'Refresh'}</Text>
        </Pressable>
      </View>

      <View style={styles.readinessCard}>
        <View style={styles.readinessCopy}>
          <Text style={styles.cardKicker}>TARGET-ROLE COMPATIBILITY</Text>
          <Text style={styles.readinessTitle}>{gap.readiness}% estimated readiness</Text>
          <Text style={styles.readinessBody}>Estimated from resume evidence and M7 requirements, not a hiring probability.</Text>
        </View>
        <View style={styles.readinessRing}><Text style={styles.readinessNumber}>{gap.readiness}</Text></View>
      </View>

      <View style={styles.gapRow}>
        {[
          ['Acquired', gap.acquired, colors.success],
          ['Partial', gap.partial, colors.warning],
          ['Missing', gap.missing, colors.error],
        ].map(([label, count, color]) => (
          <View key={String(label)} style={styles.gapCard}>
            <View style={[styles.gapDot, { backgroundColor: String(color) }]} />
            <Text style={styles.gapCount}>{String(count)}</Text>
            <Text style={styles.gapLabel}>{String(label)}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.sectionTitle}>Skill priorities</Text>
      {gap.skills.slice(0, 6).map((skill) => (
        <View key={skill.name} style={styles.skillCard}>
          <View style={styles.skillTop}>
            <View>
              <Text style={styles.skillName}>{skill.name}</Text>
              <Text style={styles.skillCategory}>{skill.category}</Text>
            </View>
            <View style={[styles.statusPill, skill.proficiency === 'acquired' ? styles.acquired : skill.proficiency === 'partial' ? styles.partial : styles.missing]}>
              <Text style={styles.statusText}>{skill.proficiency === 'acquired' ? 'Acquired' : skill.proficiency === 'partial' ? 'Partial' : 'Missing'}</Text>
            </View>
          </View>
          {skill.evidence.length ? <Text style={styles.evidenceText}>{skill.evidence[0]}</Text> : <Text style={styles.evidenceText}>No convincing resume evidence found.</Text>}
        </View>
      ))}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Personalized roadmap</Text>
        <Text style={styles.sectionMeta}>{plan.dailyHours} hrs/day · {plan.pace}</Text>
      </View>
      {plan.phases.map((phase, index) => (
        <View key={phase.name} style={styles.phaseCard}>
          <Pressable style={styles.phaseHeader} onPress={() => setExpandedPhase(expandedPhase === index ? -1 : index)}>
            <View>
              <Text style={styles.phaseName}>{phase.name}</Text>
              <Text style={styles.phaseMeta}>{phase.durationWeeks} weeks · {phase.modules.length} modules</Text>
            </View>
            <Text style={styles.phaseChevron}>{expandedPhase === index ? '−' : '+'}</Text>
          </Pressable>
          {expandedPhase === index ? phase.modules.map((module) => (
            <View key={module.skill} style={styles.moduleCard}>
              <Text style={styles.moduleSkill}>{module.skill}</Text>
              <Text style={styles.moduleReason}>{module.reason}</Text>
              <Text style={styles.moduleLabel}>Objectives</Text>
              {module.objectives.map((objective) => <Text key={objective} style={styles.bullet}>• {objective}</Text>)}
              <Text style={styles.moduleMeta}>{module.durationHours} hrs · Target: {module.targetProficiency}</Text>
              <Text style={styles.moduleLabel}>Free learning resources</Text>
              {module.resources.map((resource) => (
                <Pressable key={resource.url} style={styles.resourceRow} onPress={() => void Linking.openURL(resource.url)}>
                  <View style={styles.resourceCopy}>
                    <Text style={styles.resourceTitle}>{resource.title}</Text>
                    <Text style={styles.resourceMeta}>{resource.platform} · {resource.type} · ~{resource.estimatedMinutes} min</Text>
                  </View>
                  <Text style={styles.resourceArrow}>→</Text>
                </Pressable>
              ))}
              <Text style={styles.projectText}><Text style={styles.moduleLabel}>Mini project: </Text>{module.miniProject}</Text>
              <Text style={styles.assessmentText}><Text style={styles.moduleLabel}>Assessment: </Text>{module.assessment}</Text>
            </View>
          )) : null}
        </View>
      ))}

      <View style={styles.assistantCard}>
        <Text style={styles.assistantTitle}>AI Learning Assistant</Text>
        <Text style={styles.assistantBody}>Ask for resources, explanations, practice problems, or a plan for the time you have today.</Text>
        <View style={styles.modeRow}>
          {(['READ', 'WATCH', 'LISTEN', 'PRACTISE'] as const).map((mode) => (
            <Text key={mode} style={styles.modeChip}>{mode}</Text>
          ))}
        </View>
        <TextInput
          value={question}
          onChangeText={setQuestion}
          placeholder="What should I study for two hours today?"
          placeholderTextColor={colors.subtle}
          style={styles.assistantInput}
          multiline
        />
        <Pressable style={styles.askButton} disabled={assistantLoading} onPress={() => void submitQuestion()}>
          {assistantLoading ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.askButtonText}>Ask assistant</Text>}
        </Pressable>
        {assistant ? (
          <View style={styles.answerCard}>
            <Text style={styles.answerMode}>{assistant.mode} response</Text>
            <Text style={styles.answerText}>{assistant.answer}</Text>
            <Text style={styles.nextStep}>{assistant.suggestedNextStep}</Text>
            {assistant.resources.map((resource) => (
              <Pressable key={resource.url} style={styles.answerResource} onPress={() => void Linking.openURL(resource.url)}>
                <Text style={styles.answerResourceTitle}>{resource.title}</Text>
                <Text style={styles.answerResourceMeta}>{resource.platform} · {resource.type}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.background, paddingHorizontal: 20, paddingBottom: 112 },
  emptyContainer: { backgroundColor: colors.background, flexGrow: 1, justifyContent: 'center', padding: 20 },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  centerText: { color: colors.muted, marginTop: 10 },
  emptyCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.lg, borderWidth: 1, padding: 22, ...shadows.card },
  emptyEyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.4, marginBottom: 10 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '800', lineHeight: 29 },
  emptyBody: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 12, marginBottom: 18 },
  primaryButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.sm, minHeight: 46, justifyContent: 'center' },
  primaryButtonText: { color: colors.inkOnPrimary, fontSize: 13, fontWeight: '800' },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 18, paddingTop: 16 },
  headerCopy: { flex: 1 },
  eyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginBottom: 6 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', letterSpacing: -0.7 },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 4 },
  refreshButton: { borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  refreshText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  readinessCard: { alignItems: 'center', backgroundColor: colors.primaryDark, borderRadius: radii.lg, flexDirection: 'row', padding: 18, ...shadows.card },
  readinessCopy: { flex: 1, paddingRight: 10 },
  cardKicker: { color: '#C5C6FF', fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  readinessTitle: { color: colors.inkOnPrimary, fontSize: 21, fontWeight: '800', marginTop: 8 },
  readinessBody: { color: '#D9DAFF', fontSize: 10, lineHeight: 15, marginTop: 7 },
  readinessRing: { alignItems: 'center', borderColor: '#8586F2', borderRadius: 42, borderWidth: 7, height: 84, justifyContent: 'center', width: 84 },
  readinessNumber: { color: colors.inkOnPrimary, fontSize: 25, fontWeight: '800' },
  gapRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  gapCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flex: 1, paddingVertical: 12 },
  gapDot: { borderRadius: 4, height: 8, marginBottom: 5, width: 8 },
  gapCount: { color: colors.text, fontSize: 17, fontWeight: '800' },
  gapLabel: { color: colors.muted, fontSize: 9, marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 10, marginTop: 22 },
  skillCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 8, padding: 12 },
  skillTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  skillName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  skillCategory: { color: colors.muted, fontSize: 9, marginTop: 2 },
  statusPill: { borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 5 },
  acquired: { backgroundColor: colors.successSoft },
  partial: { backgroundColor: colors.warningSoft },
  missing: { backgroundColor: colors.errorSoft },
  statusText: { color: colors.text, fontSize: 9, fontWeight: '800' },
  evidenceText: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 8 },
  sectionHeader: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between' },
  sectionMeta: { color: colors.muted, fontSize: 9 },
  phaseCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 9, overflow: 'hidden' },
  phaseHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', padding: 14 },
  phaseName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  phaseMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  phaseChevron: { color: colors.primary, fontSize: 22, fontWeight: '800' },
  moduleCard: { borderTopColor: colors.border, borderTopWidth: 1, padding: 14 },
  moduleSkill: { color: colors.primaryDark, fontSize: 15, fontWeight: '800' },
  moduleReason: { color: colors.muted, fontSize: 10, lineHeight: 15, marginBottom: 9, marginTop: 4 },
  moduleLabel: { color: colors.text, fontSize: 10, fontWeight: '800' },
  bullet: { color: colors.secondaryText, fontSize: 10, lineHeight: 16 },
  moduleMeta: { color: colors.primary, fontSize: 10, fontWeight: '800', marginTop: 8 },
  resourceRow: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 9, flexDirection: 'row', justifyContent: 'space-between', marginTop: 7, padding: 10 },
  resourceCopy: { flex: 1 },
  resourceTitle: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  resourceMeta: { color: colors.muted, fontSize: 9, marginTop: 3 },
  resourceArrow: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  projectText: { color: colors.secondaryText, fontSize: 10, lineHeight: 16, marginTop: 9 },
  assessmentText: { color: colors.secondaryText, fontSize: 10, lineHeight: 16, marginTop: 5 },
  assistantCard: { backgroundColor: colors.primaryDark, borderRadius: radii.lg, marginTop: 16, padding: 16 },
  assistantTitle: { color: colors.inkOnPrimary, fontSize: 18, fontWeight: '800' },
  assistantBody: { color: '#D9DAFF', fontSize: 10, lineHeight: 16, marginTop: 5 },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  modeChip: { backgroundColor: '#595BAF', borderRadius: radii.pill, color: colors.inkOnPrimary, fontSize: 8, fontWeight: '800', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 5 },
  assistantInput: { backgroundColor: colors.surface, borderRadius: radii.sm, color: colors.text, fontSize: 12, marginTop: 10, minHeight: 70, padding: 12, textAlignVertical: 'top' },
  askButton: { alignItems: 'center', backgroundColor: colors.accent, borderRadius: radii.sm, marginTop: 8, minHeight: 42, justifyContent: 'center' },
  askButtonText: { color: colors.inkOnPrimary, fontSize: 12, fontWeight: '800' },
  answerCard: { backgroundColor: colors.surface, borderRadius: radii.md, marginTop: 10, padding: 12 },
  answerMode: { color: colors.primary, fontSize: 9, fontWeight: '800', marginBottom: 5 },
  answerText: { color: colors.text, fontSize: 11, lineHeight: 17 },
  nextStep: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', lineHeight: 16, marginTop: 8 },
  answerResource: { borderTopColor: colors.border, borderTopWidth: 1, marginTop: 8, paddingTop: 8 },
  answerResourceTitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  answerResourceMeta: { color: colors.muted, fontSize: 9, marginTop: 3 },
  errorText: { color: colors.error, fontSize: 11, lineHeight: 16, marginBottom: 10, marginTop: 8 },
});
