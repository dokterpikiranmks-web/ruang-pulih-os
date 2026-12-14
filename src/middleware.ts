import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Protect /admin (except /admin/login), /api/admin/*, and /api/agents/*
  const isAdminPage = pathname.startsWith('/admin') && !pathname.startsWith('/admin/login');
  const isAdminApi = pathname.startsWith('/api/admin') || pathname.startsWith('/api/agents');

  if (!isAdminPage && !isAdminApi) {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // If not authenticated
  if (!user) {
    if (isAdminApi) {
      return NextResponse.json(
        { error: 'Akses ditolak: Autentikasi praktisi diperlukan.', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }
    const loginUrl = new URL('/admin/login', request.url);
    loginUrl.searchParams.set('redirectTo', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Check Email Whitelist (fail-closed in production if ADMIN_EMAILS is unset)
  const adminEmailsEnv = (process.env.ADMIN_EMAILS || '').trim();
  if (!adminEmailsEnv) {
    if (process.env.NODE_ENV === 'production') {
      if (isAdminApi) {
        return NextResponse.json(
          { error: 'Konfigurasi whitelist admin (ADMIN_EMAILS) belum diatur di server.', code: 'FORBIDDEN' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/admin/login?error=admin_whitelist_unconfigured', request.url));
    }
  } else if (user.email) {
    const allowedEmails = adminEmailsEnv
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (!allowedEmails.includes(user.email.toLowerCase())) {
      if (isAdminApi) {
        return NextResponse.json(
          { error: 'Akses ditolak: Email Anda tidak berada dalam daftar praktisi resmi.', code: 'FORBIDDEN' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/admin/login?error=unauthorized_email', request.url));
    }
  } else {
    if (isAdminApi) {
      return NextResponse.json(
        { error: 'Akses ditolak: Akun admin tidak memiliki alamat email valid.', code: 'FORBIDDEN' },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL('/admin/login?error=unauthorized_email', request.url));
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*', '/api/agents/:path*'],
};
