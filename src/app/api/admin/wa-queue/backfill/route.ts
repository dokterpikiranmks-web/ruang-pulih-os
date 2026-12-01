import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { backfillMissingRemindersForActiveAppointments } from '@/lib/wa/reminders';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const admin = createAdminClient();
    const result = await backfillMissingRemindersForActiveAppointments(admin);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.error('[Admin WA Queue Backfill] Error:', err);
    return NextResponse.json(
      { error: (err as Error).message || 'Gagal menjalankan backfill antrean WA.' },
      { status: 500 }
    );
  }
}
