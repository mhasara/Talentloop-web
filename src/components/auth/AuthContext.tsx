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
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
};

export type AppRole = 'SUPER_ADMIN' | 'HR_MANAGER' | 'RECRUITER' | 'HIRING_MANAGER' | 'INTERVIEWER' | 'EMPLOYEE';

export type StaffProfile = {
  user_id: string;
  email: string;
  full_name: string;
  role: AppRole;
  roles: AppRole[];
  permissions: string[];
  department: { id: string; name: string; slug: string } | null;
  is_active: boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const appRoles: AppRole[] = ['SUPER_ADMIN', 'HR_MANAGER', 'RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'EMPLOYEE'];
const legacyWorkspacePermission: Record<AppRole, string> = {
  SUPER_ADMIN: 'admin.workspace.access',
  HR_MANAGER: 'hr.workspace.access',
  RECRUITER: 'recruitment.workspace.access',
  HIRING_MANAGER: 'hiring_manager.workspace.access',
  INTERVIEWER: 'interviewer.workspace.access',
  EMPLOYEE: 'employee.workspace.access',
};
let accessRpcMissing = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && appRoles.includes(value as AppRole);
}

function parseStaffProfile(value: unknown, expectedUserId: string): StaffProfile | null {
  if (!isRecord(value) || value.user_id !== expectedUserId || typeof value.email !== 'string'
    || typeof value.full_name !== 'string' || !isAppRole(value.role) || value.is_active !== true
    || !Array.isArray(value.roles) || !value.roles.every(isAppRole)
    || !Array.isArray(value.permissions) || !value.permissions.every(item => typeof item === 'string')) return null;
  const department = value.department;
  if (department !== null && (!isRecord(department) || typeof department.id !== 'string'
    || typeof department.name !== 'string' || typeof department.slug !== 'string')) return null;
  return {
    user_id: value.user_id,
    email: value.email,
    full_name: value.full_name,
    role: value.role,
    roles: value.roles,
    permissions: value.permissions,
    department: department ? { id: department.id as string, name: department.name as string, slug: department.slug as string } : null,
    is_active: true,
  };
}

async function loadLegacyAccess(userId: string) {
  const legacy = await supabase.from('staff_profiles')
    .select('user_id,email,full_name,role,is_active')
    .eq('user_id', userId)
    .maybeSingle();
  if (legacy.error || !legacy.data?.is_active || !isAppRole(legacy.data.role)) {
    return { profile: null, error: legacy.error };
  }
  return {
    profile: {
      user_id: legacy.data.user_id,
      email: legacy.data.email,
      full_name: legacy.data.full_name,
      role: legacy.data.role,
      roles: [legacy.data.role],
      permissions: [legacyWorkspacePermission[legacy.data.role]],
      department: null,
      is_active: true,
    },
    error: null,
  };
}

async function loadCurrentAccess(userId: string) {
  if (accessRpcMissing) return loadLegacyAccess(userId);
  const { data, error } = await supabase.rpc('current_user_access');
  if (!error) return { profile: parseStaffProfile(data, userId), error: null };
  if (error.code !== 'PGRST202') return { profile: null, error };

  // Compatibility path for environments where the additive Phase 1 migration
  // has not been deployed yet. Remember the missing RPC to avoid repeated 404s.
  accessRpcMissing = true;
  return loadLegacyAccess(userId);
}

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
    void loadCurrentAccess(userId)
      .then(({ profile: loadedProfile, error: profileLoadError }) => {
        if (ignore) return;
        if (profileLoadError) {
          setProfile(null);
          const databaseSetupMissing = ['42P01', '42501', 'PGRST202', 'PGRST205'].includes(profileLoadError.code ?? '');
          setProfileError(databaseSetupMissing
            ? 'The staff database setup is incomplete. Apply the Recruitment System Supabase migration, then try again.'
            : 'Your staff profile could not be loaded. Contact your administrator.');
        } else if (!loadedProfile) {
          setProfile(null);
          setProfileError('This account has no Recruitment System staff access. Contact your administrator.');
        } else {
          setProfile(loadedProfile);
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
      const { profile: loadedProfile, error: refreshError } = await loadCurrentAccess(userId!);
      if (ignore) return;
      if (refreshError || !loadedProfile) {
        setProfile(null);
        setProfileError('Account access is unavailable. Contact your administrator.');
      } else {
        setProfile(loadedProfile);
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
    async signInWithGoogle() {
      setError(null);
      const { error: signInError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/`,
        },
      });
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
