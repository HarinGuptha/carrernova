import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Alert, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BottomTabBar } from '../components/BottomTabBar';
import { isSupabaseConfigured } from '../config/supabase';
import { completeAuthCallback, requiresEmailVerification, subscribeToAuthState } from '../services/supabaseAuth';
import { DiscoverScreen } from '../screens/DiscoverScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { PracticeScreen } from '../screens/PracticeScreen';
import { CareerHubScreen } from '../screens/CareerHubScreen';
import { RoadmapScreen } from '../screens/RoadmapScreen';
import { SignupScreen } from '../screens/SignupScreen';
import { VerifyEmailScreen } from '../screens/VerifyEmailScreen';
import { getUserProfile } from '../services/supabaseProfile';
import { requestPersonalizedRecommendationRefresh } from '../services/supabaseJobs';
import { AppTab } from '../types';
import type { CandidateProfile } from '../types/profile';
import { colors } from '../theme';

export default function AppNavigator() {
  const [activeTab, setActiveTab] = useState<AppTab>('Home');
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(isSupabaseConfigured);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [authError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to frontend/.env.',
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }

    let active = true;
    let currentUserId: string | null | undefined;
    let currentProfileReady: boolean | undefined;
    const unsubscribe = subscribeToAuthState((_event, session) => {
      const nextUser = session?.user ?? null;
      const nextUserId = nextUser?.id ?? null;
      const profileReady = Boolean(nextUser && !requiresEmailVerification(nextUser));
      const identityChanged = currentUserId !== nextUserId;
      if (identityChanged) {
        currentUserId = nextUserId;
        setActiveTab('Home');
        setProfile(null);
        setProfileError(null);
      }
      if (currentProfileReady !== profileReady) {
        currentProfileReady = profileReady;
        setIsProfileLoading(profileReady);
      }
      setUser(nextUser);
      setIsAuthLoading(false);
      if (nextUser) {
        setPendingVerificationEmail(null);
      }
    });

    const handleAuthUrl = (url: string | null) => {
      if (!url) return;
      void completeAuthCallback(url)
        .then((handled) => {
          if (active && handled) setPendingVerificationEmail(null);
        })
        .catch((error: unknown) => {
          if (active) {
            Alert.alert('Sign-in could not be completed', error instanceof Error ? error.message : 'Please try again.');
          }
        });
    };

    const linkSubscription = Platform.OS === 'web'
      ? null
      : Linking.addEventListener('url', ({ url }) => handleAuthUrl(url));
    if (Platform.OS !== 'web') {
      void Linking.getInitialURL().then((url) => handleAuthUrl(url ?? null)).catch((error: unknown) => {
        if (active) {
          Alert.alert('Sign-in could not be completed', error instanceof Error ? error.message : 'Please try again.');
        }
      });
    }

    return () => {
      active = false;
      unsubscribe();
      linkSubscription?.remove();
    };
  }, []);

  useEffect(() => {
    if (!user || requiresEmailVerification(user)) {
      return;
    }

    let isMounted = true;

    getUserProfile(user)
      .then((savedProfile) => {
        if (!savedProfile) {
          throw new Error('The Supabase profile was not created for this account.');
        }
        if (isMounted) setProfile(savedProfile);
      })
      .catch((error: Error) => {
        if (__DEV__) console.error('Unable to load user profile.', error);
        if (isMounted) setProfileError('We could not load your profile. Please try again.');
      })
      .finally(() => {
        if (isMounted) setIsProfileLoading(false);
      });

    return () => { isMounted = false; };
  }, [user]);

  if (authError) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          <View style={styles.loading}>
            <Text style={styles.loadingText}>{authError}</Text>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (isAuthLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={styles.loadingText}>Checking authentication...</Text>
      </View>
    );
  }

  if (!user) {
    if (pendingVerificationEmail) {
      return (
        <SafeAreaProvider>
          <SafeAreaView style={styles.safeArea}>
            <StatusBar style="dark" />
            <VerifyEmailScreen
              email={pendingVerificationEmail}
              user={null}
              onVerified={setUser}
              onReturnToLogin={() => setPendingVerificationEmail(null)}
            />
          </SafeAreaView>
        </SafeAreaProvider>
      );
    }

    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          {authMode === 'login' ? (
            <LoginScreen
              onSwitchToSignup={() => setAuthMode('signup')}
              onVerificationPending={setPendingVerificationEmail}
            />
          ) : (
            <SignupScreen
              onSwitchToLogin={() => setAuthMode('login')}
              onVerificationPending={setPendingVerificationEmail}
            />
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (requiresEmailVerification(user)) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          <VerifyEmailScreen
            email={user.email ?? ''}
            user={user}
            onVerified={setUser}
            onReturnToLogin={() => setPendingVerificationEmail(null)}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        {activeTab === 'Home' ? <HomeScreen onNavigate={setActiveTab} displayName={profile?.displayName ?? user.email?.split('@')[0]} /> : null}
        {activeTab === 'Discover' ? (
          <DiscoverScreen
            userId={user.id}
            preferences={profile?.preferences}
            preferencesLoading={isProfileLoading}
            onProfilePress={() => setActiveTab('Profile')}
          />
        ) : null}
        {activeTab === 'Practice' ? <PracticeScreen userId={user.id} /> : null}
        {activeTab === 'Career Hub' ? <CareerHubScreen userId={user.id} /> : null}
        {activeTab === 'Roadmap' ? (
          <RoadmapScreen userId={user.id} />
        ) : null}
        {activeTab === 'Profile' ? (
          <ProfileScreen
            key={user.id}
            user={user}
            profile={profile}
            isLoading={isProfileLoading}
            error={profileError}
            onProfileUpdated={(displayName) => setProfile((current) => current ? { ...current, displayName } : current)}
            onReviewedProfileUpdated={(reviewedProfile) => setProfile((current) => current ? { ...current, reviewedProfile } : current)}
            onPreferencesUpdated={(preferences) => setProfile((current) => current ? { ...current, preferences } : current)}
            onRefreshRecommendations={requestPersonalizedRecommendationRefresh}
            onClose={() => setActiveTab('Home')}
          />
        ) : null}
        <BottomTabBar activeTab={activeTab} onTabChange={setActiveTab} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  loading: { alignItems: 'center', backgroundColor: colors.background, flex: 1, justifyContent: 'center' },
  loadingText: { color: colors.muted, fontSize: 13, marginTop: 12 },
});
