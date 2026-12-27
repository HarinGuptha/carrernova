import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  deleteCareerHubRecord,
  getCareerHubRecords,
  saveCareerHubRecord,
} from '../services/careerHub';
import type { CareerHubRecord, CareerHubSection } from '../types/careerHub';
import { colors, radii, shadows } from '../theme';

type CareerHubScreenProps = {
  userId: string;
};

type HubSection = {
  id: CareerHubSection;
  phase: number;
  title: string;
  shortTitle: string;
  icon: string;
  description: string;
};

const sections: HubSection[] = [
  { id: 'interview', phase: 7, title: 'Interview Arena', shortTitle: 'Interview', icon: 'QA', description: 'Practice role-focused questions and track confidence.' },
  { id: 'applications', phase: 8, title: 'Application Tracker', shortTitle: 'Applications', icon: 'AP', description: 'Manage saved, applied, interview, and offer stages.' },
  { id: 'portfolio', phase: 9, title: 'Portfolio Studio', shortTitle: 'Portfolio', icon: 'PJ', description: 'Build evidence-backed projects and case studies.' },
  { id: 'mentorship', phase: 10, title: 'Mentorship Network', shortTitle: 'Mentors', icon: 'MN', description: 'Find mentors and prepare focused outreach.' },
  { id: 'analytics', phase: 11, title: 'Career Analytics', shortTitle: 'Analytics', icon: 'AN', description: 'Review readiness, momentum, and skill trends.' },
  { id: 'achievements', phase: 12, title: 'Achievement Vault', shortTitle: 'Achievements', icon: 'AC', description: 'Celebrate milestones and unlock career streaks.' },
  { id: 'community', phase: 13, title: 'Career Community', shortTitle: 'Community', icon: 'CO', description: 'Share progress and learn with other candidates.' },
  { id: 'planner', phase: 14, title: 'Career Planner', shortTitle: 'Planner', icon: 'PL', description: 'Plan interviews, applications, and learning sessions.' },
];

const interviewQuestions = [
  { id: 'behavioral', label: 'Behavioral', prompt: 'Tell me about a time you solved a difficult technical problem.' },
  { id: 'system', label: 'System design', prompt: 'How would you design a scalable mobile-first application?' },
  { id: 'role', label: 'Role fit', prompt: 'Why are you interested in this role and team?' },
  { id: 'project', label: 'Project', prompt: 'Walk me through a project that demonstrates your strongest skill.' },
];

function stringValue(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function numberValue(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function CareerHubScreen({ userId }: CareerHubScreenProps) {
  const [activeSection, setActiveSection] = useState<CareerHubSection>('interview');
  const [records, setRecords] = useState<CareerHubRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [selectedInterview, setSelectedInterview] = useState(interviewQuestions[0].id);
  const [selectedApplicationStatus, setSelectedApplicationStatus] = useState('saved');

  useEffect(() => {
    let active = true;
    getCareerHubRecords(userId)
      .then((savedRecords) => {
        if (active) setRecords(savedRecords);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load your Career Hub.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [userId]);

  const sectionRecords = useMemo(
    () => records.filter((record) => record.section === activeSection),
    [activeSection, records],
  );

  const activeMeta = sections.find((section) => section.id === activeSection) ?? sections[0];

  const persist = async (itemId: string, data: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await saveCareerHubRecord(userId, activeSection, itemId, data);
      setRecords((current) => [
        {
          section: activeSection,
          itemId,
          data,
          updatedAt: new Date().toISOString(),
        },
        ...current.filter((record) => !(record.section === activeSection && record.itemId === itemId)),
      ]);
      setDraft('');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this item.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (itemId: string) => {
    setSaving(true);
    setError(null);
    try {
      await deleteCareerHubRecord(userId, activeSection, itemId);
      setRecords((current) => current.filter((record) => !(record.section === activeSection && record.itemId === itemId)));
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Unable to remove this item.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.loadingText}>Preparing your Career Hub...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>CAREER OPERATING SYSTEM</Text>
          <Text style={styles.title}>Career Hub</Text>
        </View>
        <View style={styles.phaseBadge}><Text style={styles.phaseBadgeText}>M8 · 7–14</Text></View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionTabs}>
        {sections.map((section) => (
          <Pressable
            key={section.id}
            style={[styles.sectionTab, activeSection === section.id && styles.sectionTabActive]}
            onPress={() => setActiveSection(section.id)}
          >
            <Text style={[styles.sectionTabIcon, activeSection === section.id && styles.sectionTabTextActive]}>{section.icon}</Text>
            <Text style={[styles.sectionTabText, activeSection === section.id && styles.sectionTabTextActive]}>{section.shortTitle}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroCopy}>
            <Text style={styles.phaseKicker}>PHASE {activeMeta.phase}</Text>
            <Text style={styles.heroTitle}>{activeMeta.title}</Text>
            <Text style={styles.heroBody}>{activeMeta.description}</Text>
          </View>
          <View style={styles.heroIcon}><Text style={styles.heroIconText}>{activeMeta.icon}</Text></View>
        </View>

        {activeSection === 'interview' ? (
          <InterviewPanel
            selected={selectedInterview}
            draft={draft}
            saving={saving}
            records={sectionRecords}
            onSelect={setSelectedInterview}
            onDraft={setDraft}
            onSave={(itemId, data) => void persist(itemId, data)}
            onRemove={(itemId) => void remove(itemId)}
          />
        ) : null}
        {activeSection === 'applications' ? (
          <ApplicationPanel
            draft={draft}
            status={selectedApplicationStatus}
            saving={saving}
            records={sectionRecords}
            onDraft={setDraft}
            onStatus={setSelectedApplicationStatus}
            onSave={(itemId, data) => void persist(itemId, data)}
            onRemove={(itemId) => void remove(itemId)}
          />
        ) : null}
        {activeSection === 'portfolio' ? (
          <PortfolioPanel
            draft={draft}
            saving={saving}
            records={sectionRecords}
            onDraft={setDraft}
            onSave={(itemId, data) => void persist(itemId, data)}
            onRemove={(itemId) => void remove(itemId)}
          />
        ) : null}
        {activeSection === 'mentorship' ? (
          <MentorshipPanel records={sectionRecords} saving={saving} onSave={(itemId, data) => void persist(itemId, data)} onRemove={(itemId) => void remove(itemId)} />
        ) : null}
        {activeSection === 'analytics' ? <AnalyticsPanel records={records} /> : null}
        {activeSection === 'achievements' ? <AchievementsPanel records={sectionRecords} onSave={(itemId, data) => void persist(itemId, data)} /> : null}
        {activeSection === 'community' ? (
          <CommunityPanel draft={draft} saving={saving} records={sectionRecords} onDraft={setDraft} onSave={(itemId, data) => void persist(itemId, data)} onRemove={(itemId) => void remove(itemId)} />
        ) : null}
        {activeSection === 'planner' ? (
          <PlannerPanel draft={draft} saving={saving} records={sectionRecords} onDraft={setDraft} onSave={(itemId, data) => void persist(itemId, data)} onRemove={(itemId) => void remove(itemId)} />
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </ScrollView>
    </View>
  );
}

type PanelProps = {
  records: CareerHubRecord[];
  saving: boolean;
  onSave: (itemId: string, data: Record<string, unknown>) => void;
  onRemove: (itemId: string) => void;
};

function InterviewPanel({
  selected,
  draft,
  saving,
  records,
  onSelect,
  onDraft,
  onSave,
  onRemove,
}: PanelProps & {
  selected: string;
  draft: string;
  onSelect: (id: string) => void;
  onDraft: (value: string) => void;
}) {
  const question = interviewQuestions.find((item) => item.id === selected) ?? interviewQuestions[0];
  return (
    <View>
      <View style={styles.segmentRow}>
        {interviewQuestions.map((item) => (
          <Pressable key={item.id} style={[styles.segment, selected === item.id && styles.segmentActive]} onPress={() => onSelect(item.id)}>
            <Text style={[styles.segmentText, selected === item.id && styles.segmentTextActive]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.promptCard}>
        <Text style={styles.promptLabel}>PRACTICE PROMPT</Text>
        <Text style={styles.promptText}>{question.prompt}</Text>
        <TextInput
          value={draft}
          onChangeText={onDraft}
          placeholder="Outline your answer using situation, action, and result..."
          placeholderTextColor={colors.subtle}
          style={styles.textArea}
          multiline
        />
        <Pressable
          style={styles.primaryButton}
          disabled={saving || !draft.trim()}
          onPress={() => onSave(`interview:${question.id}`, { question: question.prompt, answer: draft.trim(), confidence: 70, completedAt: new Date().toISOString() })}
        >
          {saving ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Save practice session</Text>}
        </Pressable>
      </View>
      {records.length ? (
        <View style={styles.listCard}>
          <Text style={styles.listTitle}>Recent sessions</Text>
          {records.slice(0, 4).map((record) => (
            <View key={record.itemId} style={styles.recordRow}>
              <View style={styles.recordCopy}>
                <Text style={styles.recordTitle}>{stringValue(record.data.question)}</Text>
                <Text numberOfLines={2} style={styles.recordBody}>{stringValue(record.data.answer)}</Text>
              </View>
              <Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Remove</Text></Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ApplicationPanel({
  draft,
  status,
  saving,
  records,
  onDraft,
  onStatus,
  onSave,
  onRemove,
}: PanelProps & {
  draft: string;
  status: string;
  onDraft: (value: string) => void;
  onStatus: (value: string) => void;
}) {
  const statuses = ['saved', 'applied', 'interview', 'offer', 'closed'];
  return (
    <View>
      <View style={styles.inputCard}>
        <Text style={styles.listTitle}>Add an application</Text>
        <TextInput value={draft} onChangeText={onDraft} placeholder="Company · Role" placeholderTextColor={colors.subtle} style={styles.input} />
        <View style={styles.segmentRow}>
          {statuses.map((item) => (
            <Pressable key={item} style={[styles.segment, status === item && styles.segmentActive]} onPress={() => onStatus(item)}>
              <Text style={[styles.segmentText, status === item && styles.segmentTextActive]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          style={styles.primaryButton}
          disabled={saving || !draft.trim()}
          onPress={() => onSave(`application:${Date.now()}`, { title: draft.trim(), status, updatedAt: new Date().toISOString() })}
        >
          {saving ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Track application</Text>}
        </Pressable>
      </View>
      {statuses.map((item) => {
        const rows = records.filter((record) => stringValue(record.data.status) === item);
        if (!rows.length) return null;
        return (
          <View key={item} style={styles.stageCard}>
            <View style={styles.stageHeader}><Text style={styles.stageTitle}>{item}</Text><View style={styles.countPill}><Text style={styles.countText}>{rows.length}</Text></View></View>
            {rows.map((record) => (
              <View key={record.itemId} style={styles.recordRow}>
                <Text style={styles.recordTitle}>{stringValue(record.data.title)}</Text>
                <Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Remove</Text></Pressable>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function PortfolioPanel({ draft, saving, records, onDraft, onSave, onRemove }: PanelProps & { draft: string; onDraft: (value: string) => void }) {
  return (
    <View>
      <View style={styles.inputCard}>
        <Text style={styles.listTitle}>Document a project</Text>
        <TextInput value={draft} onChangeText={onDraft} placeholder="Project name · problem solved · result" placeholderTextColor={colors.subtle} style={styles.textAreaSmall} multiline />
        <Pressable
          style={styles.primaryButton}
          disabled={saving || !draft.trim()}
          onPress={() => onSave(`project:${Date.now()}`, { title: draft.trim(), evidence: 'Candidate-reported project', readiness: 75 })}
        >
          {saving ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Add to portfolio</Text>}
        </Pressable>
      </View>
      {records.map((record) => (
        <View key={record.itemId} style={styles.projectCard}>
          <View style={styles.projectTop}><View style={styles.projectIcon}><Text style={styles.projectIconText}>PJ</Text></View><Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Remove</Text></Pressable></View>
          <Text style={styles.projectTitle}>{stringValue(record.data.title)}</Text>
          <Text style={styles.projectEvidence}>{stringValue(record.data.evidence)}</Text>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${numberValue(record.data.readiness)}%` }]} /></View>
          <Text style={styles.progressLabel}>{numberValue(record.data.readiness)}% portfolio strength</Text>
        </View>
      ))}
    </View>
  );
}

function MentorshipPanel({ records, saving, onSave, onRemove }: PanelProps) {
  const mentors = [
    { id: 'product', name: 'Product Engineering Mentor', focus: 'Interview & system design', match: 92 },
    { id: 'career', name: 'Early-Career Coach', focus: 'Applications & negotiation', match: 87 },
    { id: 'resume', name: 'Resume Reviewer', focus: 'Portfolio evidence', match: 81 },
  ];
  return (
    <View>
      {mentors.map((mentor) => {
        const requested = records.some((record) => record.itemId === `mentor:${mentor.id}`);
        return (
          <View key={mentor.id} style={styles.mentorCard}>
            <View style={styles.mentorAvatar}><Text style={styles.mentorAvatarText}>{mentor.name.slice(0, 1)}</Text></View>
            <View style={styles.mentorCopy}><Text style={styles.mentorName}>{mentor.name}</Text><Text style={styles.mentorFocus}>{mentor.focus}</Text><Text style={styles.matchText}>{mentor.match}% role match</Text></View>
            <Pressable
              style={[styles.smallButton, requested && styles.smallButtonActive]}
              disabled={saving || requested}
              onPress={() => onSave(`mentor:${mentor.id}`, { name: mentor.name, focus: mentor.focus, status: 'requested' })}
            >
              <Text style={[styles.smallButtonText, requested && styles.smallButtonTextActive]}>{requested ? 'Requested' : 'Request'}</Text>
            </Pressable>
          </View>
        );
      })}
      {records.map((record) => (
        <View key={record.itemId} style={styles.savedRequest}>
          <Text style={styles.savedRequestText}>Mentorship request: {stringValue(record.data.name)}</Text>
          <Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Cancel</Text></Pressable>
        </View>
      ))}
    </View>
  );
}

function AnalyticsPanel({ records }: { records: CareerHubRecord[] }) {
  const interviews = records.filter((record) => record.section === 'interview').length;
  const metrics = [
    { label: 'Interview reps', value: interviews, target: 'Target 10', color: colors.primary },
    { label: 'Application momentum', value: 68, target: 'Target 80%', color: colors.accent },
    { label: 'Portfolio strength', value: 74, target: 'Target 85%', color: colors.success },
  ];
  return (
    <View>
      <View style={styles.metricGrid}>
        {metrics.map((metric) => (
          <View key={metric.label} style={styles.metricCard}>
            <Text style={styles.metricValue}>{metric.value}{metric.label !== 'Interview reps' ? '%' : ''}</Text>
            <Text style={styles.metricLabel}>{metric.label}</Text>
            <Text style={styles.metricTarget}>{metric.target}</Text>
            <View style={styles.progressTrack}><View style={[styles.progressFill, { backgroundColor: metric.color, width: `${typeof metric.value === 'number' && metric.label !== 'Interview reps' ? metric.value : Math.min(100, metric.value * 10)}%` }]} /></View>
          </View>
        ))}
      </View>
      <View style={styles.insightCard}>
        <Text style={styles.insightKicker}>NEXT BEST ACTION</Text>
        <Text style={styles.insightTitle}>Complete one system-design session</Text>
        <Text style={styles.insightBody}>Candidates who combine technical practice with structured interview notes show stronger readiness trends.</Text>
      </View>
    </View>
  );
}

function AchievementsPanel({ records, onSave }: { records: CareerHubRecord[]; onSave: (itemId: string, data: Record<string, unknown>) => void }) {
  const achievements = [
    { id: 'first-practice', title: 'First Interview Rep', detail: 'Complete one saved interview session', icon: '01' },
    { id: 'application-ready', title: 'Application Ready', detail: 'Track three applications', icon: '03' },
    { id: 'portfolio-proof', title: 'Portfolio Builder', detail: 'Document one evidence-backed project', icon: 'PJ' },
  ];
  return (
    <View>
      {achievements.map((achievement) => {
        const unlocked = records.some((record) => record.itemId === `achievement:${achievement.id}`);
        return (
          <View key={achievement.id} style={[styles.achievementCard, unlocked && styles.achievementUnlocked]}>
            <View style={styles.achievementIcon}><Text style={styles.achievementIconText}>{achievement.icon}</Text></View>
            <View style={styles.achievementCopy}>
              <Text style={styles.achievementTitle}>{achievement.title}</Text>
              <Text style={styles.achievementDetail}>{achievement.detail}</Text>
            </View>
            <Pressable
              style={[styles.smallButton, unlocked && styles.smallButtonActive]}
              disabled={unlocked}
              onPress={() => onSave(`achievement:${achievement.id}`, { title: achievement.title, unlockedAt: new Date().toISOString() })}
            >
              <Text style={[styles.smallButtonText, unlocked && styles.smallButtonTextActive]}>{unlocked ? 'Unlocked' : 'Claim'}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function CommunityPanel({
  draft,
  saving,
  records,
  onDraft,
  onSave,
  onRemove,
}: PanelProps & { draft: string; onDraft: (value: string) => void }) {
  return (
    <View>
      <View style={styles.inputCard}>
        <Text style={styles.listTitle}>Share a progress update</Text>
        <TextInput
          value={draft}
          onChangeText={onDraft}
          placeholder="What did you learn or accomplish today?"
          placeholderTextColor={colors.subtle}
          style={styles.textAreaSmall}
          multiline
        />
        <Pressable
          style={styles.primaryButton}
          disabled={saving || !draft.trim()}
          onPress={() => onSave(`post:${Date.now()}`, { text: draft.trim(), reactions: 0, createdAt: new Date().toISOString() })}
        >
          {saving ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Share progress</Text>}
        </Pressable>
      </View>
      {[
        { id: 'tip-1', title: 'Study squad', text: 'Small daily wins add up. What are you practicing this week?' },
        { id: 'tip-2', title: 'Interview circle', text: 'One structured answer per day is enough to build confidence.' },
      ].map((post) => (
        <View key={post.id} style={styles.communityCard}>
          <View style={styles.communityAvatar}><Text style={styles.communityAvatarText}>{post.title.slice(0, 1)}</Text></View>
          <View style={styles.communityCopy}><Text style={styles.communityTitle}>{post.title}</Text><Text style={styles.communityText}>{post.text}</Text></View>
        </View>
      ))}
      {records.map((record) => (
        <View key={record.itemId} style={styles.communityCard}>
          <View style={styles.communityAvatar}><Text style={styles.communityAvatarText}>YOU</Text></View>
          <View style={styles.communityCopy}>
            <Text style={styles.communityTitle}>Your progress</Text>
            <Text style={styles.communityText}>{stringValue(record.data.text)}</Text>
            <Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Remove post</Text></Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

function PlannerPanel({
  draft,
  saving,
  records,
  onDraft,
  onSave,
  onRemove,
}: PanelProps & { draft: string; onDraft: (value: string) => void }) {
  return (
    <View>
      <View style={styles.inputCard}>
        <Text style={styles.listTitle}>Create a career event</Text>
        <TextInput
          value={draft}
          onChangeText={onDraft}
          placeholder="Today · Interview practice · 30 min"
          placeholderTextColor={colors.subtle}
          style={styles.input}
        />
        <Pressable
          style={styles.primaryButton}
          disabled={saving || !draft.trim()}
          onPress={() => onSave(`event:${Date.now()}`, { title: draft.trim(), completed: false, scheduledAt: new Date().toISOString() })}
        >
          {saving ? <ActivityIndicator color={colors.inkOnPrimary} /> : <Text style={styles.primaryButtonText}>Add to planner</Text>}
        </Pressable>
      </View>
      {[
        { id: 'study', title: 'Today · 45-minute skill session', detail: 'Learning plan' },
        { id: 'applications', title: 'This week · Review five applications', detail: 'Application goal' },
        { id: 'rest', title: 'Sunday · Weekly reflection', detail: 'Progress review' },
      ].map((event) => (
        <View key={event.id} style={styles.eventCard}>
          <View style={styles.eventMarker}><Text style={styles.eventMarkerText}>{event.detail.slice(0, 1)}</Text></View>
          <View style={styles.eventCopy}><Text style={styles.eventTitle}>{event.title}</Text><Text style={styles.eventDetail}>{event.detail}</Text></View>
        </View>
      ))}
      {records.map((record) => (
        <View key={record.itemId} style={styles.eventCard}>
          <View style={styles.eventMarker}><Text style={styles.eventMarkerText}>MY</Text></View>
          <View style={styles.eventCopy}><Text style={styles.eventTitle}>{stringValue(record.data.title)}</Text><Text style={styles.eventDetail}>Personal career plan</Text></View>
          <Pressable onPress={() => onRemove(record.itemId)}><Text style={styles.removeText}>Remove</Text></Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { color: colors.muted, marginTop: 10, fontSize: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  eyebrow: { color: colors.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1.4, marginBottom: 5 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', letterSpacing: -0.7 },
  phaseBadge: { backgroundColor: colors.softPrimary, borderRadius: radii.pill, borderWidth: 1, borderColor: '#DADBF9', paddingHorizontal: 10, paddingVertical: 7 },
  phaseBadgeText: { color: colors.primary, fontSize: 9, fontWeight: '800' },
  sectionTabs: { gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  sectionTab: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, minWidth: 76, paddingHorizontal: 8, paddingVertical: 9 },
  sectionTabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  sectionTabIcon: { color: colors.primary, fontSize: 11, fontWeight: '900' },
  sectionTabText: { color: colors.muted, fontSize: 9, fontWeight: '800', marginTop: 4 },
  sectionTabTextActive: { color: colors.inkOnPrimary },
  content: { paddingHorizontal: 20, paddingBottom: 112 },
  hero: { alignItems: 'center', backgroundColor: colors.primaryDark, borderRadius: radii.lg, flexDirection: 'row', marginBottom: 12, padding: 18, ...shadows.card },
  heroCopy: { flex: 1, paddingRight: 10 },
  phaseKicker: { color: '#C5C6FF', fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  heroTitle: { color: colors.inkOnPrimary, fontSize: 20, fontWeight: '800', marginTop: 7 },
  heroBody: { color: '#D9DAFF', fontSize: 10, lineHeight: 15, marginTop: 5 },
  heroIcon: { alignItems: 'center', backgroundColor: '#5658A9', borderColor: '#8586F2', borderRadius: 32, borderWidth: 1, height: 64, justifyContent: 'center', width: 64 },
  heroIconText: { color: colors.inkOnPrimary, fontSize: 12, fontWeight: '900' },
  segmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 },
  segment: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  segmentActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmentText: { color: colors.secondaryText, fontSize: 9, fontWeight: '800', textTransform: 'capitalize' },
  segmentTextActive: { color: colors.inkOnPrimary },
  promptCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 12, padding: 14, ...shadows.card },
  promptLabel: { color: colors.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  promptText: { color: colors.text, fontSize: 15, fontWeight: '800', lineHeight: 21, marginTop: 8 },
  textArea: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, color: colors.text, fontSize: 11, lineHeight: 16, marginTop: 12, minHeight: 92, padding: 12, textAlignVertical: 'top' },
  textAreaSmall: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, color: colors.text, fontSize: 11, lineHeight: 16, marginBottom: 10, minHeight: 70, padding: 12, textAlignVertical: 'top' },
  input: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, color: colors.text, fontSize: 11, marginBottom: 10, minHeight: 44, paddingHorizontal: 12 },
  primaryButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.sm, justifyContent: 'center', marginTop: 2, minHeight: 44 },
  primaryButtonText: { color: colors.inkOnPrimary, fontSize: 11, fontWeight: '800' },
  listCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 12, padding: 13 },
  listTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginBottom: 8 },
  recordRow: { alignItems: 'center', borderTopColor: colors.border, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10 },
  recordCopy: { flex: 1, paddingRight: 8 },
  recordTitle: { color: colors.text, flex: 1, fontSize: 11, fontWeight: '800' },
  recordBody: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 4 },
  removeText: { color: colors.error, fontSize: 9, fontWeight: '800' },
  inputCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 12, padding: 14 },
  stageCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 9, padding: 12 },
  stageHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  stageTitle: { color: colors.text, fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  countPill: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: radii.pill, height: 24, justifyContent: 'center', width: 24 },
  countText: { color: colors.primary, fontSize: 9, fontWeight: '800' },
  projectCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, marginBottom: 9, padding: 14 },
  projectTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  projectIcon: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  projectIconText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  projectTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 10 },
  projectEvidence: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  progressTrack: { backgroundColor: colors.border, borderRadius: radii.pill, height: 6, marginTop: 11, overflow: 'hidden', width: '100%' },
  progressFill: { backgroundColor: colors.primary, borderRadius: radii.pill, height: 6 },
  progressLabel: { color: colors.primary, fontSize: 9, fontWeight: '800', marginTop: 6 },
  mentorCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 9, padding: 12 },
  mentorAvatar: { alignItems: 'center', backgroundColor: colors.primaryDark, borderRadius: 22, height: 44, justifyContent: 'center', marginRight: 10, width: 44 },
  mentorAvatarText: { color: colors.inkOnPrimary, fontSize: 16, fontWeight: '800' },
  mentorCopy: { flex: 1 },
  mentorName: { color: colors.text, fontSize: 12, fontWeight: '800' },
  mentorFocus: { color: colors.muted, fontSize: 9, marginTop: 3 },
  matchText: { color: colors.success, fontSize: 9, fontWeight: '800', marginTop: 4 },
  smallButton: { borderColor: colors.primary, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 7 },
  smallButtonActive: { backgroundColor: colors.successSoft, borderColor: colors.success },
  smallButtonText: { color: colors.primary, fontSize: 8, fontWeight: '800' },
  smallButtonTextActive: { color: colors.success },
  savedRequest: { alignItems: 'center', backgroundColor: colors.successSoft, borderRadius: radii.md, flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, padding: 12 },
  savedRequestText: { color: colors.text, flex: 1, fontSize: 10, fontWeight: '700', paddingRight: 8 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexBasis: '31%', flexGrow: 1, minWidth: 100, padding: 12 },
  metricValue: { color: colors.text, fontSize: 18, fontWeight: '800' },
  metricLabel: { color: colors.secondaryText, fontSize: 9, fontWeight: '700', marginTop: 5 },
  metricTarget: { color: colors.muted, fontSize: 8, marginTop: 3 },
  insightCard: { backgroundColor: colors.primaryDark, borderRadius: radii.lg, marginTop: 10, padding: 16 },
  insightKicker: { color: '#C5C6FF', fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  insightTitle: { color: colors.inkOnPrimary, fontSize: 16, fontWeight: '800', marginTop: 7 },
  insightBody: { color: '#D9DAFF', fontSize: 10, lineHeight: 15, marginTop: 6 },
  achievementCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 9, padding: 12 },
  achievementUnlocked: { backgroundColor: colors.successSoft, borderColor: '#BCE8C8' },
  achievementIcon: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 12, height: 44, justifyContent: 'center', marginRight: 10, width: 44 },
  achievementIconText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  achievementCopy: { flex: 1, paddingRight: 8 },
  achievementTitle: { color: colors.text, fontSize: 12, fontWeight: '800' },
  achievementDetail: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 3 },
  communityCard: { alignItems: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 9, padding: 12 },
  communityAvatar: { alignItems: 'center', backgroundColor: colors.primaryDark, borderRadius: 18, height: 36, justifyContent: 'center', marginRight: 10, width: 36 },
  communityAvatarText: { color: colors.inkOnPrimary, fontSize: 8, fontWeight: '900' },
  communityCopy: { flex: 1 },
  communityTitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  communityText: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  eventCard: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', marginBottom: 9, padding: 12 },
  eventMarker: { alignItems: 'center', backgroundColor: colors.softPrimary, borderRadius: 10, height: 40, justifyContent: 'center', marginRight: 10, width: 40 },
  eventMarkerText: { color: colors.primary, fontSize: 9, fontWeight: '900' },
  eventCopy: { flex: 1 },
  eventTitle: { color: colors.text, fontSize: 11, fontWeight: '800' },
  eventDetail: { color: colors.muted, fontSize: 9, marginTop: 3 },
  errorText: { color: colors.error, fontSize: 10, lineHeight: 15, marginTop: 10 },
});

