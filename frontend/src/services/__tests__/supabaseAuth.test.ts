import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import * as WebBrowser from 'expo-web-browser';
import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../config/supabase';
import {
  completeAuthCallback,
  getAuthErrorMessage,
  loginWithEmail,
  logout,
  refreshCurrentUser,
  registerWithEmail,
  resendEmailVerification,
  requiresEmailVerification,
  signInWithGitHub,
  signInWithGoogle,
  subscribeToAuthState,
  validateEmail,
  validatePassword,
} from '../supabaseAuth';

const mockOpenAuthSession = WebBrowser.openAuthSessionAsync as jest.MockedFunction<
  typeof WebBrowser.openAuthSessionAsync
>;
let mockPlatformOS = 'web';

jest.mock('react-native', () => {
  return {
    Platform: {
      get OS() {
        return mockPlatformOS;
      },
    },
  };
});

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

jest.mock('expo-auth-session', () => ({
  makeRedirectUri: jest.fn(() => 'careernova://auth/callback'),
}));

jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
}));

const asyncMock = () => jest.fn<(...args: unknown[]) => Promise<unknown>>();

const mockAuth = {
  signUp: asyncMock(),
  signInWithPassword: asyncMock(),
  resend: asyncMock(),
  getSession: asyncMock(),
  getUser: asyncMock(),
  signOut: asyncMock(),
  onAuthStateChange: jest.fn<(...args: unknown[]) => unknown>(),
  signInWithOAuth: asyncMock(),
  exchangeCodeForSession: asyncMock(),
};

const mockClient = { auth: mockAuth } as unknown as ReturnType<typeof getSupabaseClient>;

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatformOS = 'web';
  (getSupabaseClient as jest.Mock).mockReturnValue(mockClient);
  mockAuth.signUp.mockResolvedValue({
    data: { user: { id: 'supabase-user-id' }, session: null },
    error: null,
  });
  mockAuth.signInWithPassword.mockResolvedValue({
    data: { user: { id: 'supabase-user-id' }, session: {} },
    error: null,
  });
  mockAuth.resend.mockResolvedValue({ error: null });
  mockAuth.getSession.mockResolvedValue({ data: { session: { access_token: 'test-access-token' } }, error: null });
  mockAuth.getUser.mockResolvedValue({
    data: { user: { id: 'supabase-user-id' } },
    error: null,
  });
  mockAuth.signOut.mockResolvedValue({ error: null });
  mockAuth.signInWithOAuth.mockResolvedValue({
    data: { url: 'https://supabase.example/auth/v1/authorize?provider=google' },
    error: null,
  });
  mockAuth.exchangeCodeForSession.mockResolvedValue({
    data: { session: {} },
    error: null,
  });
  mockOpenAuthSession.mockResolvedValue({
    type: 'success',
    url: 'careernova://auth/callback',
  });
});

describe('Supabase authentication', () => {
  test('validates email and the existing minimum password length', () => {
    expect(validateEmail(' person@example.com ')).toBe(true);
    expect(validateEmail('invalid-email')).toBe(false);
    expect(validatePassword('12345')).toBe(false);
    expect(validatePassword('123456')).toBe(true);
  });

  test('creates a fresh Supabase account and requests an email confirmation redirect', async () => {
    await registerWithEmail(' person@example.com ', 'secure-password');

    expect(mockAuth.signUp).toHaveBeenCalledWith({
      email: 'person@example.com',
      password: 'secure-password',
      options: { emailRedirectTo: expect.any(String) },
    });
  });

  test('resends signup confirmation for the entered email', async () => {
    await resendEmailVerification('person@example.com');

    expect(mockAuth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'person@example.com',
      options: { emailRedirectTo: expect.any(String) },
    });
  });

  test('reports duplicate email signup without creating another account', async () => {
    mockAuth.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: 'user_already_exists' },
    });

    await expect(registerWithEmail('person@example.com', 'secure-password'))
      .rejects.toMatchObject({
        code: 'user_already_exists',
        message: 'An account already exists for this email. Please sign in instead.',
      });
  });

  test('signs in an existing account through Supabase Auth', async () => {
    await loginWithEmail(' person@example.com ', 'secure-password');

    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: 'person@example.com',
      password: 'secure-password',
    });
  });

  test('routes unconfirmed email accounts to verification with a safe message', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: 'email_not_confirmed' },
    });

    await expect(loginWithEmail('person@example.com', 'secure-password'))
      .rejects.toMatchObject({
        code: 'email_not_confirmed',
        message: 'Verify your email before signing in.',
      });
    expect(getAuthErrorMessage('invalid_credentials')).toBe('Your email or password is incorrect.');
  });

  test('uses the current Supabase session when refreshing the authenticated user', async () => {
    await expect(refreshCurrentUser()).resolves.toEqual({ id: 'supabase-user-id' });
    expect(mockAuth.getSession).toHaveBeenCalledTimes(1);
    expect(mockAuth.getUser).toHaveBeenCalledTimes(1);
  });

  test('signs out through Supabase Auth', async () => {
    await logout();
    expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
  });

  test('unsubscribes from Supabase auth state changes', () => {
    const unsubscribe = jest.fn();
    mockAuth.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe } },
    });
    const listener = jest.fn();

    const stopListening = subscribeToAuthState(listener);
    stopListening();

    expect(mockAuth.onAuthStateChange).toHaveBeenCalledWith(listener);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test('uses the Supabase browser OAuth redirect on web', async () => {
    mockPlatformOS = 'web';

    await signInWithGoogle();

    expect(mockAuth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: expect.any(String),
        skipBrowserRedirect: false,
      },
    });
    expect(mockOpenAuthSession).not.toHaveBeenCalled();
  });

  test('uses GitHub as a separate Supabase OAuth provider on web', async () => {
    await signInWithGitHub();

    expect(mockAuth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'github',
      options: {
        redirectTo: expect.any(String),
        skipBrowserRedirect: false,
      },
    });
  });

  test('opens the native OAuth browser and exchanges the PKCE callback code', async () => {
    mockPlatformOS = 'android';
    mockOpenAuthSession.mockResolvedValue({
      type: 'success',
      url: 'careernova://auth/callback?code=native-test-code',
    });

    await signInWithGoogle();

    expect(mockOpenAuthSession).toHaveBeenCalledWith(
      'https://supabase.example/auth/v1/authorize?provider=google',
      expect.any(String),
    );
    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('native-test-code');
  });

  test('exchanges the native GitHub callback using the configured app redirect', async () => {
    mockPlatformOS = 'android';
    mockAuth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://supabase.example/auth/v1/authorize?provider=github' },
      error: null,
    });
    mockOpenAuthSession.mockResolvedValue({
      type: 'success',
      url: 'careernova://auth/callback?code=native-github-code',
    });

    await signInWithGitHub();

    expect(mockOpenAuthSession).toHaveBeenCalledWith(
      'https://supabase.example/auth/v1/authorize?provider=github',
      expect.any(String),
    );
    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('native-github-code');
  });

  test('exchanges a deep-link code once even if both browser and link handlers receive it', async () => {
    const url = 'careernova://auth/callback?code=duplicate-test-code';

    await expect(completeAuthCallback(url)).resolves.toBe(true);
    await expect(completeAuthCallback(url)).resolves.toBe(true);

    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  test('requires verification only for unconfirmed email identities', () => {
    const unconfirmedEmailUser: User = {
      id: 'email-user',
      email: 'person@example.com',
      app_metadata: { provider: 'email' },
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    const confirmedGoogleUser: User = {
      id: 'google-user',
      email: 'person@example.com',
      app_metadata: { provider: 'google' },
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    };

    expect(requiresEmailVerification(unconfirmedEmailUser)).toBe(true);
    expect(requiresEmailVerification(confirmedGoogleUser)).toBe(false);
  });
});
