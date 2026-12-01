import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { processWaQueueBatch } from '@/lib/wa/queue-processor';
import { backfillMissingRemindersForActiveAppointments } from '@/lib/wa/reminders';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const admin = createAdminClient();
    const backfill = await backfillMissingRemindersForActiveAppointments(admin);
    const summary = await processWaQueueBatch(admin, { limit: 15 });

    return NextResponse.json({
      ...summary,
      backfill,
    });
  } catch (err) {
    console.error('[Admin WA Queue Trigger] Error:', err);
    return NextResponse.json(
      { error: (err as Error).message || 'Gagal memproses antrean WA.' },
      { status: 500 }
    );
  }
}
