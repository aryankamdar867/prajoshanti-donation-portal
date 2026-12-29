import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import * as authService from '../services/authService';
import { logAuditEvent } from '../services/auditService';

export const AuthContext = createContext(null);

/**
 * status:
 *   'unconfigured'  - Supabase env vars missing
 *   'loading'       - resolving session / admin check
 *   'signed_out'    - no session
 *   'unauthorised'  - signed in, but not the registered administrator
 *   'admin'         - signed in as the administrator
 *   'error'         - admin check failed (e.g. migrations not applied)
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState(isSupabaseConfigured ? 'loading' : 'unconfigured');
  const [authError, setAuthError] = useState(null);
  const checkedUserRef = useRef(null);
  const latestUserRef = useRef(null);

  const resolveSession = useCallback(async (nextSession) => {
    setSession(nextSession);
    const userId = nextSession?.user?.id ?? null;
    latestUserRef.current = userId;
    if (!userId) {
      checkedUserRef.current = null;
      setStatus('signed_out');
      return;
    }
    // Avoid re-checking on token refreshes for the same user.
    if (checkedUserRef.current === userId) return;
    setStatus('loading');
    try {
      const isAdmin = await authService.checkIsAdmin(userId);
      if (latestUserRef.current !== userId) return; // superseded by a newer auth event
      checkedUserRef.current = userId;
      setAuthError(null);
      setStatus(isAdmin ? 'admin' : 'unauthorised');
    } catch (error) {
      if (latestUserRef.current !== userId) return;
      checkedUserRef.current = null;
      setAuthError(error.message || 'Unable to verify administrator access.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active) resolveSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Defer to avoid running Supabase calls inside the auth callback.
      setTimeout(() => {
        if (active) resolveSession(nextSession);
      }, 0);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [resolveSession]);

  const signIn = useCallback(async (email, password) => {
    const data = await authService.signInWithPassword(email, password);
    const userId = data.user?.id;
    const isAdmin = await authService.checkIsAdmin(userId);
    if (!isAdmin) {
      await authService.signOut();
      const error = new Error('This account is not authorised to access the portal.');
      error.code = 'not_admin';
      throw error;
    }
    checkedUserRef.current = userId;
    latestUserRef.current = userId;
    setSession(data.session);
    setStatus('admin');
    logAuditEvent({ adminId: userId, action: 'admin_login', entityType: 'auth' });
    return data;
  }, []);

  const signOut = useCallback(async () => {
    const userId = session?.user?.id;
    if (userId && status === 'admin') {
      await logAuditEvent({ adminId: userId, action: 'admin_logout', entityType: 'auth' });
    }
    await authService.signOut();
    checkedUserRef.current = null;
    latestUserRef.current = null;
    setSession(null);
    setStatus('signed_out');
  }, [session, status]);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      status,
      isAdmin: status === 'admin',
      authError,
      signIn,
      signOut,
    }),
    [session, status, authError, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
