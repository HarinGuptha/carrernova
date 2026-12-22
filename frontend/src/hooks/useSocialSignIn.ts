import { useState } from 'react';
import { Alert } from 'react-native';
import { signInWithGitHub as startGitHubSignIn, signInWithGoogle as startGoogleSignIn } from '../services/supabaseAuth';

type OAuthProvider = 'google' | 'github';

export function useSocialSignIn() {
  const [loadingProvider, setLoadingProvider] = useState<OAuthProvider | null>(null);

  const signIn = async (provider: OAuthProvider) => {
    if (loadingProvider) {
      return;
    }

    setLoadingProvider(provider);
    try {
      if (provider === 'google') {
        await startGoogleSignIn();
      } else {
        await startGitHubSignIn();
      }
    } catch (error) {
      const providerLabel = provider === 'google' ? 'Google' : 'GitHub';
      Alert.alert(`${providerLabel} sign-in failed`, error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoadingProvider(null);
    }
  };

  return {
    loadingProvider,
    signInWithGoogle: () => signIn('google'),
    signInWithGitHub: () => signIn('github'),
  };
}
