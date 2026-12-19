/**
 * Ruang Pulih OS — Synchronous Booking Ticket Delivery + wa_queue Safety Net
 * Guarantees:
 * 1. Awaits Fonnte delivery with controlled 8s timeout before API response returns.
 * 2. Checks Fonnte device connection state so disconnected/invalid tokens never mark SENT falsely.
 * 3. Records exact status (SENT / PENDING / FAILED) and last_error into `wa_queue`.
 * 4. Always returns honest `wa_delivery` object + 1-click `manual_wa_fallback_url`.
 */

import {
  buildManualWaUrl,
  checkFonnteDeviceStatus,
  isPermanentFonnteError,
  normalizeFonnteTarget,
  sendWhatsAppMessage,
  type FonnteDeviceHealth,
  type FonnteSendResult,
} from '@/lib/wa/fonnte';
import { buildBookingTicketMessage } from '@/lib/wa/reminders';
import type { ServicePackageKey, SessionFormat } from '@/lib/utils/service-meta';

export type WaDeliveryStatus = 'SENT' | 'QUEUED_RETRY' | 'FAILED' | 'SKIPPED';

export interface WaDeliveryOutcome {
  sent: boolean;
  status: WaDeliveryStatus;
  error_detail: string | null;
  manual_wa_fallback_url: string;
  ticket_url: string;
  ticket_text: string;
  queue_id?: string | null;
}

export interface DeliverBookingTicketParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any;
  appointmentId: string;
  patientId: string;
  fullName: string;
  whatsapp: string;
  magicToken: string;
  pinLast4: string;
  slotStart: string;
  serviceKey?: ServicePackageKey;
  packageType?: string | null;
  notes?: string | null;
  sessionFormat?: SessionFormat;
  customPriceIdr?: number | null;
  isPackageSession?: boolean;
  packageNote?: string | null;
  visitNumber?: number | null;
  sendWaNotification?: boolean;
  existingQueueId?: string | null;
  // Injectable overrides for deterministic unit testing
  sendFn?: (p: { target: string; message: string; timeoutMs?: number }) => Promise<FonnteSendResult>;
  deviceCheckFn?: (timeoutMs?: number) => Promise<FonnteDeviceHealth>;
}

export async function deliverBookingTicketWithFallback(
  params: DeliverBookingTicketParams
): Promise<WaDeliveryOutcome> {
  const normalizedPhone = normalizeFonnteTarget(params.whatsapp);
  const ticket = buildBookingTicketMessage({
    fullName: params.fullName,
    slotStart: params.slotStart,
    magicToken: params.magicToken,
    pinLast4: params.pinLast4,
    serviceKey: params.serviceKey,
    packageType: params.packageType,
    notes: params.notes,
    sessionFormat: params.sessionFormat,
    customPriceIdr: params.customPriceIdr,
    isPackageSession: params.isPackageSession,
    packageNote: params.packageNote,
    visitNumber: params.visitNumber,
  });

  const manualWaFallbackUrl = buildManualWaUrl(normalizedPhone, ticket.manualMessage);

  if (params.sendWaNotification === false) {
    return {
      sent: false,
      status: 'SKIPPED',
      error_detail: null,
      manual_wa_fallback_url: manualWaFallbackUrl,
      ticket_url: ticket.ticketUrl,
      ticket_text: ticket.manualMessage,
      queue_id: params.existingQueueId || null,
    };
  }

  let queueId = params.existingQueueId || null;

  if (!queueId && params.admin) {
    try {
      const { data: inserted } = await params.admin
        .from('wa_queue')
        .insert({
          appointment_id: params.appointmentId,
          patient_id: params.patientId,
          trigger_type: 'BOOKING',
          scheduled_for: new Date().toISOString(),
          message_body: ticket.gatewayMessage,
          status: 'PENDING',
          retry_count: 0,
        })
        .select('id')
        .single();
      queueId = inserted?.id || null;
    } catch (qInsertErr) {
      console.warn('[TicketDelivery] Failed to insert BOOKING row in wa_queue:', qInsertErr);
    }
  } else if (queueId && params.admin) {
    // Ensure queue row holds the latest clean gateway message
    await params.admin
      .from('wa_queue')
      .update({ message_body: ticket.gatewayMessage })
      .eq('id', queueId);
  }

  const checkDevice = params.deviceCheckFn || checkFonnteDeviceStatus;
  const sendMsg = params.sendFn || sendWhatsAppMessage;

  const hasToken = Boolean(
    process.env.FONNTE_TOKEN &&
      process.env.FONNTE_TOKEN.trim() !== '' &&
      !process.env.FONNTE_TOKEN.includes('placeholder')
  );

  // When no custom test stubs and no token in production, fail honestly instead of silently mocking
  if (!hasToken && !params.sendFn && !params.deviceCheckFn) {
    const errMsg = 'FONNTE_TOKEN belum dikonfigurasi pada environment server.';
    if (queueId && params.admin) {
      await params.admin
        .from('wa_queue')
        .update({ status: 'FAILED', last_error: errMsg })
        .eq('id', queueId);
    }
    return {
      sent: false,
      status: 'FAILED',
      error_detail: errMsg,
      manual_wa_fallback_url: manualWaFallbackUrl,
      ticket_url: ticket.ticketUrl,
      ticket_text: ticket.manualMessage,
      queue_id: queueId,
    };
  }

  // Verify device connection before sending so disconnected devices don't falsely mark SENT
  const deviceHealth = await checkDevice(3500);
  if (deviceHealth.status === 'TOKEN_ERROR') {
    const errMsg = deviceHealth.reason || 'Token Fonnte tidak valid (token invalid).';
    if (queueId && params.admin) {
      await params.admin
        .from('wa_queue')
        .update({ status: 'FAILED', last_error: errMsg })
        .eq('id', queueId);
    }
    return {
      sent: false,
      status: 'FAILED',
      error_detail: errMsg,
      manual_wa_fallback_url: manualWaFallbackUrl,
      ticket_url: ticket.ticketUrl,
      ticket_text: ticket.manualMessage,
      queue_id: queueId,
    };
  }

  if (deviceHealth.status === 'DISCONNECTED') {
    const errMsg =
      deviceHealth.reason ||
      'Perangkat WhatsApp Fonnte terputus (DISCONNECTED). Hubungkan ulang perangkat di dashboard Fonnte.';
    if (queueId && params.admin) {
      await params.admin
        .from('wa_queue')
        .update({
          status: 'PENDING',
          scheduled_for: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
          last_error: errMsg,
        })
        .eq('id', queueId);
    }
    return {
      sent: false,
      status: 'QUEUED_RETRY',
      error_detail: errMsg,
      manual_wa_fallback_url: manualWaFallbackUrl,
      ticket_url: ticket.ticketUrl,
      ticket_text: ticket.manualMessage,
      queue_id: queueId,
    };
  }

  // Synchronous awaited send (8s controlled timeout)
  const sendRes = await sendMsg({
    target: normalizedPhone,
    message: ticket.gatewayMessage,
    timeoutMs: 8000,
  });

  if (sendRes.success) {
    if (queueId && params.admin) {
      await params.admin
        .from('wa_queue')
        .update({
          status: 'SENT',
          sent_at: new Date().toISOString(),
          last_error: null,
        })
        .eq('id', queueId);
    }
    return {
      sent: true,
      status: 'SENT',
      error_detail: null,
      manual_wa_fallback_url: manualWaFallbackUrl,
      ticket_url: ticket.ticketUrl,
      ticket_text: ticket.manualMessage,
      queue_id: queueId,
    };
  }

  const errMsg = sendRes.error || 'Gagal mengirim tiket WhatsApp via Fonnte.';
  const isPermanent = isPermanentFonnteError(errMsg);
  const nextStatus: WaDeliveryStatus = isPermanent ? 'FAILED' : 'QUEUED_RETRY';

  if (queueId && params.admin) {
    await params.admin
      .from('wa_queue')
      .update({
        status: isPermanent ? 'FAILED' : 'PENDING',
        retry_count: 1,
        scheduled_for: isPermanent
          ? new Date().toISOString()
          : new Date(Date.now() + 2 * 60 * 1000).toISOString(),
        last_error: errMsg,
      })
      .eq('id', queueId);
  }

  return {
    sent: false,
    status: nextStatus,
    error_detail: errMsg,
    manual_wa_fallback_url: manualWaFallbackUrl,
    ticket_url: ticket.ticketUrl,
    ticket_text: ticket.manualMessage,
    queue_id: queueId,
  };
}
