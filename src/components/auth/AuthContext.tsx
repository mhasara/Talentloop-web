import type { Session, User } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { supabase } from '../../lib/supabase';

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  error: string | null;
  profile: StaffProfile | null;
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
};

export type AppRole = 'SUPER_ADMIN' | 'HR_MANAGER' | 'RECRUITER' | 'HIRING_MANAGER' | 'INTERVIEWER' | 'EMPLOYEE';

export type StaffProfile = {
  user_id: string;
  email: string;
  full_name: string;
  role: AppRole;
  is_active: boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // oxlint-disable-next-line react/set-state-in-effect -- auth state is synchronized from Supabase.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      setSession(data.session);
      setError(sessionError?.message ?? null);
      setIsAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setIsAuthLoading(false);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  /* oxlint-disable react/set-state-in-effect -- profile state synchronizes with the external Supabase session. */
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) {
      setProfile(null);
      setProfileError(null);
      setProfileUserId(null);
      setIsProfileLoading(false);
      return;
    }

    let ignore = false;
    setIsProfileLoading(true);
    void supabase
      .from('staff_profiles')
      .select('user_id,email,full_name,role,is_active')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error: profileLoadError }) => {
        if (ignore) return;
        if (profileLoadError) {
          setProfile(null);
          const databaseSetupMissing = ['42P01', '42501', 'PGRST205'].includes(profileLoadError.code ?? '');
          setProfileError(databaseSetupMissing
            ? 'The staff database setup is incomplete. Apply the Recruitment System Supabase migration, then try again.'
            : 'Your staff profile could not be loaded. Contact your administrator.');
        } else if (!data) {
          setProfile(null);
          setProfileError('This account has no Recruitment System staff access. Contact your administrator.');
        } else if (!data.is_active) {
          setProfile(null);
          setProfileError('This Recruitment System account is inactive. Contact your administrator.');
        } else {
          setProfile(data as StaffProfile);
          setProfileError(null);
        }
        setProfileUserId(userId);
        setIsProfileLoading(false);
      });

    return () => { ignore = true; };
  }, [session]);
  /* oxlint-enable react/set-state-in-effect */

  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) return;
    let ignore = false;
    async function refreshAccess() {
      const { data, error: refreshError } = await supabase.from('staff_profiles').select('user_id,email,full_name,role,is_active').eq('user_id', userId).maybeSingle();
      if (ignore) return;
      if (refreshError || !data?.is_active) {
        setProfile(null);
        setProfileError('Account access is unavailable. Contact your administrator.');
      } else {
        setProfile(data as StaffProfile);
        setProfileError(null);
      }
    }
    const timer = window.setInterval(() => void refreshAccess(), 30000);
    const onFocus = () => void refreshAccess();
    window.addEventListener('focus', onFocus);
    return () => { ignore = true; window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [session?.user.id]);

  const isLoading = isAuthLoading
    || isProfileLoading
    || Boolean(session && profileUserId !== session.user.id);

  const value = useMemo<AuthContextValue>(() => ({
    session,
    user: session?.user ?? null,
    isLoading,
    error,
    profile,
    profileError,
    async signIn(email, password) {
      setError(null);
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(signInError.message);
        throw signInError;
      }
    },
    async signOut() {
      setError(null);
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        setError(signOutError.message);
        throw signOutError;
      }
    },
    async resetPassword(email) {
      setError(null);
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/set-password`,
      });
      if (resetError) {
        setError(resetError.message);
        throw resetError;
      }
    },
  }), [error, isLoading, profile, profileError, session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components -- the hook and provider share one private context.
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
