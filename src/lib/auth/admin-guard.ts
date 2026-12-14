import { createClient } from '@/lib/supabase/server';

export interface AdminAuthCheckResult {
  authenticated: boolean;
  email: string | null;
  reason?: string;
}

/**
 * Checks whether the current request comes from an authenticated practitioner session
 * matching ADMIN_EMAILS (fails closed in production if ADMIN_EMAILS is unset).
 */
export async function checkAuthenticatedAdminSession(): Promise<AdminAuthCheckResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { authenticated: false, email: null, reason: 'UNAUTHORIZED' };
    }

    const adminEmailsEnv = (process.env.ADMIN_EMAILS || '').trim();
    if (!adminEmailsEnv) {
      if (process.env.NODE_ENV === 'production') {
        return {
          authenticated: false,
          email: user.email || null,
          reason: 'ADMIN_WHITELIST_UNCONFIGURED',
        };
      }
      return { authenticated: true, email: user.email || null };
    }

    const allowedEmails = adminEmailsEnv
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    if (!user.email || !allowedEmails.includes(user.email.toLowerCase())) {
      return {
        authenticated: false,
        email: user.email || null,
        reason: 'FORBIDDEN',
      };
    }

    return { authenticated: true, email: user.email };
  } catch {
    return { authenticated: false, email: null, reason: 'AUTH_ERROR' };
  }
}

export async function isAuthenticatedAdminSession(): Promise<boolean> {
  const res = await checkAuthenticatedAdminSession();
  return res.authenticated;
}
