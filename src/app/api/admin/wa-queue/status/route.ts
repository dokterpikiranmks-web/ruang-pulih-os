import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = createAdminClient();
    const nowMs = Date.now();
    const nowParts = getWITAParts(nowMs);

    // Compute WITA start of today and end of tomorrow
    const todayStartIso = createWITAISOString(nowParts.year, nowParts.month, nowParts.day, 0, 0, 0);
    const tomorrowEndDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + 2));
    const tomorrowEndIso = createWITAISOString(
      tomorrowEndDate.getUTCFullYear(),
      tomorrowEndDate.getUTCMonth() + 1,
      tomorrowEndDate.getUTCDate(),
      0,
      0,
      0
    );

    // 1. Pending WA queue rows for today & tomorrow WITA (plus any overdue pending)
    const { data: pendingRows, error: pendingErr } = await admin
      .from('wa_queue')
      .select('id, appointment_id, trigger_type, scheduled_for, status, retry_count, last_error, patients(full_name, whatsapp)')
      .eq('status', 'PENDING')
      .lte('scheduled_for', tomorrowEndIso)
      .order('scheduled_for', { ascending: true })
      .limit(50);

    if (pendingErr) {
      throw new Error(pendingErr.message);
    }

    const pendingList = pendingRows || [];
    const pendingRemindersTodayTomorrow = pendingList.filter(
      (r) =>
        (r.trigger_type === 'H_MINUS_1' || r.trigger_type === 'H_MINUS_2H') &&
        r.scheduled_for >= todayStartIso
    );
    const pendingWithRetryError = pendingList.filter(
      (r) => (r.retry_count || 0) > 0 || Boolean(r.last_error)
    );

    // 2. Count recent SENT in last 24h
    const last24hIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const { count: sent24hCount } = await admin
      .from('wa_queue')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'SENT')
      .gte('sent_at', last24hIso);

    // 3. Check future active appointments missing H-1 / H-2H reminders
    const { data: futureAppts } = await admin
      .from('appointments')
      .select('id, slot_start, status')
      .in('status', ['BOOKED', 'CONFIRMED'])
      .gt('slot_start', new Date(nowMs).toISOString());

    const futureIds = (futureAppts || []).map((a) => a.id);
    let missingReminderCount = 0;

    if (futureIds.length > 0) {
      const { data: existingRem } = await admin
        .from('wa_queue')
        .select('appointment_id, trigger_type, status')
        .in('appointment_id', futureIds)
        .in('trigger_type', ['H_MINUS_1', 'H_MINUS_2H'])
        .in('status', ['PENDING', 'SENT']);

      const coveredSet = new Set((existingRem || []).map((r) => r.appointment_id));
      for (const appt of futureAppts || []) {
        const diffMins = (new Date(appt.slot_start).getTime() - nowMs) / 60000;
        if (diffMins > 120 && !coveredSet.has(appt.id)) {
          missingReminderCount++;
        }
      }
    }

    return NextResponse.json({
      success: true,
      pending_total: pendingList.length,
      pending_reminders_today_tomorrow: pendingRemindersTodayTomorrow.length,
      pending_h_minus_1: pendingRemindersTodayTomorrow.filter((r) => r.trigger_type === 'H_MINUS_1').length,
      pending_h_minus_2h: pendingRemindersTodayTomorrow.filter((r) => r.trigger_type === 'H_MINUS_2H').length,
      pending_error_count: pendingWithRetryError.length,
      sent_24h_count: sent24hCount || 0,
      missing_reminders_count: missingReminderCount,
      upcoming_items: pendingList.slice(0, 15),
    });
  } catch (err) {
    console.error('[Admin WA Queue Status] Error:', err);
    return NextResponse.json(
      { error: (err as Error).message || 'Gagal memuat status antrean WA.' },
      { status: 500 }
    );
  }
}
