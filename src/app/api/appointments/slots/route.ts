import { NextResponse } from 'next/server';
import {
  calculateDaySlots,
  calculateHipnoterapiDaySlots,
  calculateAllDaySlots,
  getWITAParts,
  createWITAISOString,
  formatWITADate,
} from '@/lib/utils/timezone';
import { inferSlotDurationMinutes } from '@/lib/utils/service-meta';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get('date');
    const serviceParam = (searchParams.get('service') || 'TOTOK_SARAF').toUpperCase();

    const now = new Date();
    const nowWita = getWITAParts(now);
    const todayStr = `${nowWita.year}-${String(nowWita.month).padStart(2, '0')}-${String(nowWita.day).padStart(2, '0')}`;

    const targetDateStr =
      dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayStr;

    const baseSlots =
      serviceParam === 'ALL'
        ? calculateAllDaySlots(targetDateStr)
        : serviceParam === 'HIPNOTERAPI'
        ? calculateHipnoterapiDaySlots(targetDateStr)
        : calculateDaySlots(targetDateStr);

    const dayStartIso = createWITAISOString(
      parseInt(targetDateStr.split('-')[0], 10),
      parseInt(targetDateStr.split('-')[1], 10),
      parseInt(targetDateStr.split('-')[2], 10),
      0,
      0,
      0
    );
    const dayEndIso = createWITAISOString(
      parseInt(targetDateStr.split('-')[0], 10),
      parseInt(targetDateStr.split('-')[1], 10),
      parseInt(targetDateStr.split('-')[2], 10),
      23,
      59,
      59
    );

    const bookedIntervals: Array<{ startMs: number; endMs: number; startIso: string }> = [];

    try {
      const admin = createAdminClient();
      const { data: appointments, error: queryError } = await admin
        .from('appointments')
        .select('slot_start, slot_end, status')
        .gte('slot_start', dayStartIso)
        .lte('slot_start', dayEndIso)
        .in('status', ['BOOKED', 'CONFIRMED']);

      if (queryError) {
        console.warn('[Slots API] DB query warning:', queryError);
      } else if (appointments) {
        for (const appt of appointments) {
          const startMs = new Date(appt.slot_start).getTime();
          const endMs = appt.slot_end
            ? new Date(appt.slot_end).getTime()
            : startMs + inferSlotDurationMinutes(appt.slot_start) * 60 * 1000;
          bookedIntervals.push({
            startMs,
            endMs,
            startIso: new Date(appt.slot_start).toISOString(),
          });
        }
      }
    } catch (dbErr) {
      console.warn('[Slots API] DB connection failed, evaluating slots purely by time:', dbErr);
    }

    const nowMs = now.getTime();

    const slots = baseSlots.map((slot) => {
      const slotStartDate = new Date(slot.slot_start);
      const slotStartMs = slotStartDate.getTime();
      const slotEndMs = new Date(slot.slot_end).getTime();
      const slotStartIso = slotStartDate.toISOString();

      const isBooked = bookedIntervals.some(
        (b) => b.startIso === slotStartIso || (b.startMs < slotEndMs && b.endMs > slotStartMs)
      );
      const isPast = slotStartMs <= nowMs;

      let available = true;
      let reason: 'BOOKED' | 'PAST' | null = null;

      if (isBooked) {
        available = false;
        reason = 'BOOKED';
      } else if (isPast) {
        available = false;
        reason = 'PAST';
      }

      return {
        ...slot,
        available,
        reason,
      };
    });

    return NextResponse.json({
      success: true,
      date: targetDateStr,
      date_formatted: formatWITADate(new Date(dayStartIso)),
      timezone: 'Asia/Makassar',
      service: serviceParam,
      slots,
    });
  } catch (err) {
    console.error('[Slots API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Gagal memuat jadwal slot.', details: (err as Error).message },
      { status: 500 }
    );
  }
}
