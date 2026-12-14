import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { processWaQueueBatch } from '@/lib/wa/queue-processor';
import { backfillMissingRemindersForActiveAppointments } from '@/lib/wa/reminders';
import { isAuthorizedCronRequest } from '@/lib/wa/cron-auth';

export const dynamic = 'force-dynamic';

async function handleCronRequest(request: Request) {
  try {
    // 1. Mandatory Authorization Security Gate (case-insensitive & trimmed)
    if (!isAuthorizedCronRequest(request.headers)) {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid or missing CRON_SECRET token.' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    let backfillSummary: Record<string, unknown> | null = null;
    try {
      backfillSummary = await backfillMissingRemindersForActiveAppointments(admin);
    } catch (bfErr) {
      console.warn('[CRON WA] Backfill warning:', bfErr);
    }

    const summary = await processWaQueueBatch(admin, { limit: 25 });

    return NextResponse.json({
      ...summary,
      backfill: backfillSummary,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[CRON WA] Unexpected error:', errMsg);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem pada Cron Worker WA.', details: errMsg },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return handleCronRequest(request);
}

export async function GET(request: Request) {
  return handleCronRequest(request);
}
