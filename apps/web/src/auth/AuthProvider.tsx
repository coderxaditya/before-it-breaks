import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase.js';

interface AuthState {
  /** null = signed out; undefined = still checking the stored session. */
  session: Session | null | undefined;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({ session: null, signOut: () => Promise.resolve() });

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>(
    supabase === null ? null : undefined,
  );

  useEffect(() => {
    if (supabase === null) return;
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      // Never show one user's cached results to the next.
      if (event === 'SIGNED_OUT') queryClient.clear();
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [queryClient]);

  const signOut = async () => {
    if (supabase !== null) await supabase.auth.signOut();
  };

  return <AuthContext.Provider value={{ session, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
