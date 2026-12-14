import { sendWhatsAppMessage } from '@/lib/wa/fonnte';
import { evaluateReminderEligibility, ReminderAppointmentData } from '@/lib/wa/reminder-guard';
import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';

function computeDeferredScheduleIso(
  triggerType: string,
  appointment: { slot_start: string } | null,
  nowMs: number
): string {
  const defaultNextMs = nowMs + 30 * 60 * 1000;
  if (!appointment?.slot_start) {
    return new Date(defaultNextMs).toISOString();
  }
  const slotMs = new Date(appointment.slot_start).getTime();
  if (isNaN(slotMs)) {
    return new Date(defaultNextMs).toISOString();
  }

  if (triggerType === 'H_MINUS_2H') {
    const targetMs = Math.max(nowMs + 15 * 60 * 1000, slotMs - 160 * 60 * 1000);
    return new Date(targetMs).toISOString();
  }

  if (triggerType === 'H_MINUS_1') {
    const slotWita = getWITAParts(slotMs);
    const prevDayDate = new Date(slotMs - 24 * 60 * 60 * 1000);
    const prevParts = getWITAParts(prevDayDate);
    if (
      prevParts.year !== slotWita.year ||
      prevParts.month !== slotWita.month ||
      prevParts.day !== slotWita.day
    ) {
      const target1600Ms = new Date(
        createWITAISOString(prevParts.year, prevParts.month, prevParts.day, 16, 5, 0)
      ).getTime();
      if (target1600Ms > nowMs + 5 * 60 * 1000) {
        return new Date(target1600Ms).toISOString();
      }
    }
    return new Date(nowMs + 30 * 60 * 1000).toISOString();
  }

  return new Date(defaultNextMs).toISOString();
}

export interface ProcessWaQueueResult {
  success: boolean;
  processed_count: number;
  sent_count: number;
  cancelled_count: number;
  deferred_count: number;
  failed_count: number;
  processed: number;
  sent: number;
  cancelled: number;
  deferred: number;
  failed: number;
  results: Array<Record<string, unknown>>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function processWaQueueBatch(admin: any, options?: { limit?: number; nowMs?: number }): Promise<ProcessWaQueueResult> {
  const limit = options?.limit ?? 25;
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { data: rawQueue, error: fetchError } = await admin
    .from('wa_queue')
    .select('id, patient_id, appointment_id, trigger_type, message_body, scheduled_for, retry_count, patients(whatsapp, full_name)')
    .eq('status', 'PENDING')
    .lte('scheduled_for', nowIso)
    .lt('retry_count', 3)
    .order('scheduled_for', { ascending: true })
    .limit(limit);

  if (fetchError) {
    throw new Error(`Gagal mengambil antrean pesan: ${fetchError.message}`);
  }

  const queueItems = rawQueue || [];
  const results: Array<Record<string, unknown>> = [];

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

      results.push({ id: item.id, trigger_type: item.trigger_type, status: 'FAILED', error: 'No phone' });
      continue;
    }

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
          trigger_type: item.trigger_type,
          status: 'CANCELLED',
          reason: decision.reason,
        });
        continue;
      }

      if (decision.action === 'DEFER') {
        const nextScheduledIso = computeDeferredScheduleIso(item.trigger_type, appointment, nowMs);
        await admin
          .from('wa_queue')
          .update({
            scheduled_for: nextScheduledIso,
            last_error: decision.reason,
          })
          .eq('id', item.id);

        results.push({
          id: item.id,
          trigger_type: item.trigger_type,
          status: 'DEFERRED',
          reason: decision.reason,
        });
        continue;
      }
    }

    const sendResult = await sendWhatsAppMessage({
      target: targetPhone,
      message: item.message_body,
    });

    if (sendResult.success) {
      await admin
        .from('wa_queue')
        .update({
          status: 'SENT',
          sent_at: new Date().toISOString(),
          last_error: null,
        })
        .eq('id', item.id);

      results.push({ id: item.id, trigger_type: item.trigger_type, status: 'SENT' });
    } else {
      const nextRetry = (item.retry_count || 0) + 1;
      const isFinalFail = nextRetry >= 3;
      const backoffMinutes = nextRetry === 1 ? 2 : 10;
      const nextScheduledFor = new Date(nowMs + backoffMinutes * 60 * 1000).toISOString();

      await admin
        .from('wa_queue')
        .update({
          retry_count: nextRetry,
          status: isFinalFail ? 'FAILED' : 'PENDING',
          scheduled_for: isFinalFail ? item.scheduled_for : nextScheduledFor,
          last_error: sendResult.error || 'Fonnte delivery error',
        })
        .eq('id', item.id);

      results.push({
        id: item.id,
        trigger_type: item.trigger_type,
        status: isFinalFail ? 'FAILED' : 'RETRY',
        retry_count: nextRetry,
        error: sendResult.error,
      });
    }
  }

  const sentCount = results.filter((r) => r.status === 'SENT').length;
  const cancelledCount = results.filter((r) => r.status === 'CANCELLED').length;
  const deferredCount = results.filter((r) => r.status === 'DEFERRED').length;
  const failedCount = results.filter((r) => r.status === 'FAILED').length;

  return {
    success: true,
    processed_count: queueItems.length,
    sent_count: sentCount,
    cancelled_count: cancelledCount,
    deferred_count: deferredCount,
    failed_count: failedCount,
    processed: queueItems.length,
    sent: sentCount,
    cancelled: cancelledCount,
    deferred: deferredCount,
    failed: failedCount,
    results,
  };
}
