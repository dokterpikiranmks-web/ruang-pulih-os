import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { processWaQueueBatch } from '@/lib/wa/queue-processor';

export const dynamic = 'force-dynamic';

async function handleCronRequest(request: Request) {
  try {
    // 1. Mandatory Authorization Security Gate
    const authHeader = request.headers.get('authorization');
    const expectedSecret = process.env.CRON_SECRET;

    if (!expectedSecret || authHeader !== `Bearer ${expectedSecret}`) {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid or missing CRON_SECRET token.' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const summary = await processWaQueueBatch(admin, { limit: 10 });

    return NextResponse.json(summary);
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
