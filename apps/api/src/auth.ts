import { createClient } from '@supabase/supabase-js';
import type { RequestHandler } from 'express';
import { HttpProblem } from './problem.js';

export interface AuthUser {
  id: string;
  email: string | null;
}

/** Returns the user for a valid access token, null for an invalid or expired one. */
export type VerifyToken = (token: string) => Promise<AuthUser | null>;

/** Thrown when Supabase itself cannot be reached, so the client gets 503 rather than 401. */
export class AuthUnavailableError extends Error {}

/**
 * Verifies Supabase access tokens with getClaims: projects with asymmetric signing keys are
 * checked locally against the cached JWKS; older projects fall back to the Auth server.
 */
export function supabaseVerifier(url: string, anonKey: string): VerifyToken {
  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return async (token) => {
    const { data, error } = await supabase.auth.getClaims(token);
    if (error !== null) {
      // A rejected token is a 4xx from Auth or a local verification failure; anything else
      // (network down, 5xx) means we could not check it.
      const status = 'status' in error && typeof error.status === 'number' ? error.status : 0;
      if (status === 0 || status >= 500) throw new AuthUnavailableError(error.message);
      return null;
    }
    if (data === null) return null;
    const { sub, email } = data.claims;
    return { id: sub, email: typeof email === 'string' ? email : null };
  };
}

/** Requires `Authorization: Bearer <Supabase access token>`; puts the user on res.locals.user. */
export function requireAuth(verify: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (match?.[1] === undefined) {
      throw new HttpProblem(
        401,
        'Sign-in required',
        'Send a Supabase access token as a Bearer token.',
      );
    }
    let user: AuthUser | null;
    try {
      user = await verify(match[1]);
    } catch (error) {
      if (error instanceof AuthUnavailableError) {
        throw new HttpProblem(
          503,
          'Auth service unavailable',
          'Could not verify the session; try again.',
        );
      }
      throw error;
    }
    if (user === null) throw new HttpProblem(401, 'Invalid or expired session', 'Sign in again.');
    res.locals.user = user;
    next();
  };
}
