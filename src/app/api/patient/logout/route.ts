import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Clears the HttpOnly patient portal session cookie cleanly.
 */
export async function POST() {
  const response = NextResponse.json({ success: true });
  response.cookies.set('rp_patient_session', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
