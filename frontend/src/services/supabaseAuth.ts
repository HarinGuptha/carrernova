import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import type { Session, User } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { getSupabaseClient } from '../config/supabase';

export class AuthFlowError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'AuthFlowError';
  }
}

let completedAuthCode: string | null = null;
let pendingAuthCode: string | null = null;
let pendingAuthExchange: Promise<boolean> | null = null;

export function validateEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function validatePassword(password: string) {
  return password.length >= 6;
}

export function getAuthErrorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : 'unknown';
}

export function getAuthErrorMessage(code: string, provider = 'Authentication') {
  switch (code) {
    case 'user_already_exists':
    case 'email_exists':
      return 'An account already exists for this email. Please sign in instead.';
    case 'invalid_email':
      return 'Enter a valid email address.';
    case 'weak_password':
    case 'password_too_short':
      return 'Choose a stronger password with at least 6 characters.';
    case 'invalid_credentials':
      return 'Your email or password is incorrect.';
    case 'email_not_confirmed':
      return 'Verify your email before signing in.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts were made. Please wait before trying again.';
    case 'provider_disabled':
      return `${provider} sign-in is not enabled for this Supabase project yet.`;
    case 'network_error':
      return 'The request could not reach Supabase. Check your connection and try again.';
    default:
      return 'Authentication could not be completed. Please try again.';
  }
}

function normalizeAuthError(error: unknown, provider = 'Authentication') {
  if (error instanceof AuthFlowError) {
    return error;
  }

  const code = getAuthErrorCode(error);
  return new AuthFlowError(getAuthErrorMessage(code, provider), code);
}

export function getAuthRedirectUri() {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }

  return makeRedirectUri({ scheme: 'careernova', path: 'auth/callback' });
}

export function requiresEmailVerification(user: User) {
  const usesEmailProvider = user.app_metadata.provider === 'email'
    || user.identities?.some((identity) => identity.provider === 'email') === true;
  return usesEmailProvider && !user.email_confirmed_at;
}

export async function registerWithEmail(email: string, password: string) {
  const { data, error } = await getSupabaseClient().auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: getAuthRedirectUri() },
  });

  if (error) {
    throw normalizeAuthError(error, 'Email');
  }
  if (!data.user) {
    throw new AuthFlowError('Supabase did not return a user after signup.', 'user_not_returned');
  }

  return data;
}

export async function loginWithEmail(email: string, password: string) {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    throw normalizeAuthError(error, 'Email');
  }
  if (!data.user) {
    throw new AuthFlowError('Supabase did not return a user after sign-in.', 'user_not_returned');
  }

  return data;
}

export async function resendEmailVerification(email: string) {
  const { error } = await getSupabaseClient().auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: getAuthRedirectUri() },
  });

  if (error) {
    throw normalizeAuthError(error, 'Email verification');
  }
}

export async function refreshCurrentUser() {
  const client = getSupabaseClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) {
    throw normalizeAuthError(sessionError, 'Session');
  }
  if (!sessionData.session) {
    return null;
  }

  const { data, error } = await client.auth.getUser();
  if (error) {
    throw normalizeAuthError(error, 'Session');
  }
  return data.user;
}

export async function logout() {
  const { error } = await getSupabaseClient().auth.signOut();
  if (error) {
    throw normalizeAuthError(error, 'Sign-out');
  }
}

export function subscribeToAuthState(onChange: (event: string, session: Session | null) => void) {
  const { data: { subscription } } = getSupabaseClient().auth.onAuthStateChange(onChange);
  return () => subscription.unsubscribe();
}

export async function completeAuthCallback(url: string) {
  const callbackUrl = new URL(url);
  const errorDescription = callbackUrl.searchParams.get('error_description')
    ?? callbackUrl.searchParams.get('error');
  if (errorDescription) {
    throw new AuthFlowError(errorDescription, 'auth_callback_error');
  }

  const code = callbackUrl.searchParams.get('code');
  if (!code) {
    return false;
  }
  if (code === completedAuthCode) {
    return true;
  }
  if (code === pendingAuthCode && pendingAuthExchange) {
    return pendingAuthExchange;
  }

  pendingAuthCode = code;
  pendingAuthExchange = (async () => {
    const { error } = await getSupabaseClient().auth.exchangeCodeForSession(code);
    if (error) {
      throw normalizeAuthError(error, 'OAuth');
    }

    completedAuthCode = code;
    return true;
  })();

  try {
    return await pendingAuthExchange;
  } finally {
    pendingAuthCode = null;
    pendingAuthExchange = null;
  }
}

export type OAuthProvider = 'google' | 'github';

export async function signInWithOAuth(provider: OAuthProvider) {
  const providerName = provider === 'google' ? 'Google' : 'GitHub';
  const redirectTo = getAuthRedirectUri();
  const { data, error } = await getSupabaseClient().auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: Platform.OS !== 'web',
    },
  });

  if (error) {
    throw normalizeAuthError(error, providerName);
  }
  if (!data.url) {
    throw new AuthFlowError(`Supabase did not return a ${providerName} sign-in URL.`, 'oauth_url_missing');
  }
  if (Platform.OS === 'web') {
    return;
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type === 'success') {
    await completeAuthCallback(result.url);
  } else if (result.type === 'locked') {
    throw new AuthFlowError('Another sign-in window is already open. Close it and try again.', 'oauth_locked');
  }
}

export function signInWithGoogle() {
  return signInWithOAuth('google');
}

export function signInWithGitHub() {
  return signInWithOAuth('github');
}
