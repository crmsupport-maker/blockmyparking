import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signOut as firebaseSignOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import {
  clearEffectivePermissions,
  hasPermission,
  resolvePermissionId,
  setEffectivePermissions,
  type Permission,
} from '@/lib/permissions';
import { api } from '@/lib/api';
import { clearAppCaches } from '@/lib/pwa';
import { roleHome } from '@/lib/utils';
import type { Role, UserDoc } from '@/types';

export type AuthStatus = 'loading' | 'signed_out' | 'incomplete' | 'signed_in';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  profile: UserDoc | null;
  role: Role | null;
  homePath: string;
  hasPerm: (permission: Permission) => boolean;
  refreshProfile: () => Promise<UserDoc | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function readProfile(uid: string): Promise<UserDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return { ...(snap.data() as UserDoc), uid };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    // Before registration completes (no active claim yet) rules deny reads.
    if (code === 'permission-denied' || code === 'not-found') return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [effectivePermissions, setEffectivePermissionsList] = useState<string[] | null>(null);
  const seq = useRef(0);
  const claimSyncAttempted = useRef<string | null>(null);

  // Effective permissions come from the server (role matrix + individual
  // overrides) so revocation reaches the UI without trusting local values.
  useEffect(() => {
    if (!profile) {
      setEffectivePermissionsList(null);
      return undefined;
    }
    let cancelled = false;
    api
      .getMyPermissions()
      .then((result) => {
        if (cancelled) return;
        setEffectivePermissionsList(result.permissions);
        setEffectivePermissions(result.role, result.permissions);
      })
      .catch(() => {
        if (cancelled) return;
        setEffectivePermissionsList(null);
        setEffectivePermissions(profile.role, null);
      });
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const resolveUser = useCallback(async (nextUser: User | null) => {
    const run = ++seq.current;
    if (!nextUser) {
      setUser(null);
      setProfile(null);
      setStatus('signed_out');
      return;
    }
    setUser(nextUser);
    try {
      const tokenResult = await nextUser.getIdTokenResult();
      let nextProfile = await readProfile(nextUser.uid);
      if (run !== seq.current) return;

      if (!nextProfile) {
        setProfile(null);
        setStatus('incomplete');
        return;
      }

      if (nextProfile.status !== 'active') {
        await firebaseSignOut(auth).catch(() => undefined);
        if (run !== seq.current) return;
        setUser(null);
        setProfile(null);
        setStatus('signed_out');
        return;
      }

      // The Firestore profile is the UI source of truth. If custom claims have
      // drifted (e.g. a role change just processed), force-refresh the ID
      // token once so Security Rules evaluate with the right role/status.
      const claims = tokenResult.claims as { role?: string; status?: string; projectId?: string; blockId?: string };
      const scopeMismatch =
        nextProfile.role === 'viewer' &&
        (claims.projectId !== (nextProfile.projectId ?? '') || claims.blockId !== (nextProfile.blockId ?? ''));
      const claimsKey = `${nextUser.uid}:${nextProfile.role}:${nextProfile.status}:${nextProfile.projectId ?? ''}:${nextProfile.blockId ?? ''}`;
      if ((claims.role !== nextProfile.role || claims.status !== nextProfile.status || scopeMismatch) && claimSyncAttempted.current !== claimsKey) {
        claimSyncAttempted.current = claimsKey;
        try {
          await nextUser.getIdToken(true);
          if (run !== seq.current) return;
          nextProfile = (await readProfile(nextUser.uid)) ?? nextProfile;
        } catch {
          /* keep the profile we have; rules may still reflect old claims */
        }
      }

      if (run !== seq.current) return;
      if (nextProfile.status !== 'active') {
        await firebaseSignOut(auth).catch(() => undefined);
        return;
      }
      setProfile(nextProfile);
      setStatus('signed_in');
    } catch (error) {
      console.error('[BMP] failed to resolve signed-in user', error);
      if (run !== seq.current) return;
      setProfile(null);
      setStatus('incomplete');
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      void resolveUser(nextUser);
    });
    return unsubscribe;
  }, [resolveUser]);

  const refreshProfile = useCallback(async (): Promise<UserDoc | null> => {
    const current = auth.currentUser;
    if (!current) {
      setUser(null);
      setProfile(null);
      setStatus('signed_out');
      return null;
    }
    try {
      await current.getIdToken(true);
    } catch {
      /* token refresh is best effort */
    }
    const nextProfile = await readProfile(current.uid);
    if (nextProfile && nextProfile.status === 'active') {
      setUser(current);
      setProfile(nextProfile);
      setStatus('signed_in');
      return nextProfile;
    }
    if (nextProfile && nextProfile.status !== 'active') {
      await firebaseSignOut(auth).catch(() => undefined);
      return null;
    }
    setUser(current);
    setProfile(null);
    setStatus('incomplete');
    return null;
  }, []);

  const signOut = useCallback(async () => {
    claimSyncAttempted.current = null;
    setEffectivePermissionsList(null);
    clearEffectivePermissions();
    // Leave no offline copy of the app shell behind on a shared device.
    await clearAppCaches();
    await firebaseSignOut(auth);
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const role = profile?.role ?? null;
    return {
      status,
      user,
      profile,
      role,
      homePath: role ? roleHome(role) : '/login',
      hasPerm: (permission: Permission) =>
        effectivePermissions
          ? effectivePermissions.includes(resolvePermissionId(permission))
          : hasPermission(role, permission),
      refreshProfile,
      signOut,
    };
  }, [status, user, profile, effectivePermissions, refreshProfile, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
