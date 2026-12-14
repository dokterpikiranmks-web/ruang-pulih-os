import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { signPatientSession } from '@/lib/patient/auth';

export const dynamic = 'force-dynamic';

const VerifyPinSchema = z.object({
  magic_token: z.string().min(6, 'Token tidak valid'),
  pin_last4: z.string().length(4, 'PIN harus berupa 4 digit'),
});

// Simple best-effort in-memory rate limiter against PIN brute-force per token+IP
const failedPinAttempts = new Map<string, { count: number; blockedUntilMs: number; windowStartMs: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function getClientKey(request: Request, magicToken: string): string {
  const fwd = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'local';
  const ip = fwd.split(',')[0].trim();
  return `${ip}:${magicToken}`;
}

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = VerifyPinSchema.parse(json);

    const rateKey = getClientKey(request, payload.magic_token);
    const nowMs = Date.now();
    const entry = failedPinAttempts.get(rateKey);

    if (entry && entry.blockedUntilMs > nowMs) {
      const waitMins = Math.max(1, Math.ceil((entry.blockedUntilMs - nowMs) / 60_000));
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan PIN salah. Silakan coba lagi dalam ${waitMins} menit.`,
          code: 'RATE_LIMITED',
        },
        { status: 429 }
      );
    }

    const admin = createAdminClient();

    const { data: patient, error } = await admin
      .from('patients')
      .select('id, full_name, magic_token, pin_last4, whatsapp')
      .eq('magic_token', payload.magic_token)
      .single();

    if (error || !patient) {
      return NextResponse.json(
        { error: 'Data pasien tidak ditemukan.' },
        { status: 404 }
      );
    }

    if (patient.pin_last4 !== payload.pin_last4) {
      const prev =
        entry && nowMs - entry.windowStartMs < WINDOW_MS
          ? entry
          : { count: 0, blockedUntilMs: 0, windowStartMs: nowMs };
      const nextCount = prev.count + 1;
      const blockedUntilMs = nextCount >= MAX_ATTEMPTS ? nowMs + WINDOW_MS : 0;
      failedPinAttempts.set(rateKey, {
        count: nextCount,
        blockedUntilMs,
        windowStartMs: prev.windowStartMs,
      });

      return NextResponse.json(
        { error: 'PIN 4 digit salah. Harap masukkan 4 digit terakhir nomor WhatsApp Anda.' },
        { status: 401 }
      );
    }

    failedPinAttempts.delete(rateKey);

    // Sign patient session
    const signedSession = signPatientSession(patient.magic_token);

    const response = NextResponse.json({
      success: true,
      patient: {
        id: patient.id,
        full_name: patient.full_name,
        magic_token: patient.magic_token,
      },
    });

    response.cookies.set('rp_patient_session', signedSession, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });

    return response;
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Verify PIN API] Error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat memverifikasi PIN.' },
      { status: 500 }
    );
  }
}
