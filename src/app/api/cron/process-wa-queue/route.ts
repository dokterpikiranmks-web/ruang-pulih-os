import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { sendWhatsAppMessage } from '@/lib/wa/fonnte';
import { evaluateReminderEligibility, ReminderAppointmentData } from '@/lib/wa/reminder-guard';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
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
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // 2. Fetch max 10 pending messages due for sending (ordered by scheduled_for)
    const { data: rawQueue, error: fetchError } = await admin
      .from('wa_queue')
      .select('id, patient_id, appointment_id, trigger_type, message_body, scheduled_for, retry_count, patients(whatsapp, full_name)')
      .eq('status', 'PENDING')
      .lte('scheduled_for', nowIso)
      .lt('retry_count', 3)
      .order('scheduled_for', { ascending: true })
      .limit(10);

    if (fetchError) {
      console.error('[CRON WA] Fetch queue error:', fetchError);
      return NextResponse.json(
        { error: 'Gagal mengambil antrean pesan.' },
        { status: 500 }
      );
    }

    const queueItems = rawQueue || [];
    const results = [];

    // 3. Process each message with strict WITA guardrails
    for (const item of queueItems) {
      const patient = item.patients as unknown as {
        whatsapp?: string;
        full_name?: string;
      };

      const targetPhone = patient?.whatsapp;

      if (!targetPhone) {
        await admin
          .from('wa_queue')
          .update({
            status: 'FAILED',
            last_error: 'Nomor WhatsApp pasien tidak ditemukan.',
          })
          .eq('id', item.id);

        results.push({ id: item.id, status: 'FAILED', error: 'No phone' });
        continue;
      }

      // Fetch appointment data if appointment_id exists
      let appointment: ReminderAppointmentData | null = null;
      let hasPriorSent = false;

      if (item.appointment_id) {
        const { data: apptData } = await admin
          .from('appointments')
          .select('id, slot_start, slot_end, status, created_at')
          .eq('id', item.appointment_id)
          .single();

        if (apptData) {
          appointment = apptData;
        }

        // Idempotency check: Has this trigger_type already been sent for this appointment?
        const { data: priorSentList } = await admin
          .from('wa_queue')
          .select('id')
          .eq('appointment_id', item.appointment_id)
          .eq('trigger_type', item.trigger_type)
          .eq('status', 'SENT')
          .neq('id', item.id)
          .limit(1);

        hasPriorSent = Boolean(priorSentList && priorSentList.length > 0);
      }

      // Apply 3 Hard Guardrails + Strict WITA Windows
      const decision = evaluateReminderEligibility({
        triggerType: item.trigger_type,
        appointment,
        hasPriorSent,
        nowMs,
        bookingCreatedAtMs: appointment?.created_at
          ? new Date(appointment.created_at).getTime()
          : undefined,
      });

      if (!decision.eligible) {
        if (decision.action === 'CANCEL') {
          await admin
            .from('wa_queue')
            .update({
              status: 'CANCELLED',
              last_error: decision.reason,
            })
            .eq('id', item.id);

          results.push({
            id: item.id,
            status: 'CANCELLED',
            reason: decision.reason,
          });
          continue;
        }

        if (decision.action === 'DEFER') {
          results.push({
            id: item.id,
            status: 'DEFERRED',
            reason: decision.reason,
          });
          continue;
        }
      }

      // Send via Fonnte API
      const sendResult = await sendWhatsAppMessage({
        target: targetPhone,
        message: item.message_body,
        delay: '3-7',
      });

      if (sendResult.success) {
        await admin
          .from('wa_queue')
          .update({
            status: 'SENT',
            sent_at: new Date().toISOString(),
          })
          .eq('id', item.id);

        results.push({ id: item.id, target: targetPhone, status: 'SENT' });
      } else {
        const nextRetry = (item.retry_count || 0) + 1;
        const isFinalFail = nextRetry >= 3;

        await admin
          .from('wa_queue')
          .update({
            retry_count: nextRetry,
            status: isFinalFail ? 'FAILED' : 'PENDING',
            last_error: sendResult.error || 'Fonnte delivery error',
          })
          .eq('id', item.id);

        results.push({
          id: item.id,
          target: targetPhone,
          status: isFinalFail ? 'FAILED' : 'RETRY',
          retry_count: nextRetry,
          error: sendResult.error,
        });
      }
    }

    return NextResponse.json({
      success: true,
      processed_count: queueItems.length,
      sent_count: results.filter((r) => r.status === 'SENT').length,
      cancelled_count: results.filter((r) => r.status === 'CANCELLED').length,
      deferred_count: results.filter((r) => r.status === 'DEFERRED').length,
      failed_count: results.filter((r) => r.status === 'FAILED').length,
      results,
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

export async function GET(request: Request) {
  return POST(request);
}
