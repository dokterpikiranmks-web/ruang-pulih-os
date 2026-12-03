import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';
import { deliverBookingTicketWithFallback } from '@/lib/wa/ticket-delivery';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await Promise.resolve(params);
    const appointmentId = resolvedParams.id;

    if (!appointmentId) {
      return NextResponse.json(
        { error: 'ID Reservasi wajib diisi.', code: 'INVALID_ID' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    const { data: appt, error: fetchErr } = await admin
      .from('appointments')
      .select(
        'id, patient_id, slot_start, package_type, notes, status, patients(id, full_name, whatsapp, magic_token, pin_last4)'
      )
      .eq('id', appointmentId)
      .single();

    if (fetchErr || !appt) {
      return NextResponse.json(
        { error: 'Jadwal reservasi tidak ditemukan.', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const patient = appt.patients as unknown as {
      id: string;
      full_name: string;
      whatsapp: string;
      magic_token: string;
      pin_last4: string;
    } | null;

    if (!patient?.whatsapp) {
      return NextResponse.json(
        { error: 'Nomor WhatsApp pasien tidak ditemukan.', code: 'NO_PHONE' },
        { status: 400 }
      );
    }

    // Reuse latest BOOKING row in wa_queue if present so we don't duplicate queue history
    const { data: existingQueue } = await admin
      .from('wa_queue')
      .select('id')
      .eq('appointment_id', appointmentId)
      .eq('trigger_type', 'BOOKING')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const serviceMeta = parseAppointmentServiceMeta({
      package_type: appt.package_type,
      notes: appt.notes,
      slot_start: appt.slot_start,
    });

    const waDelivery = await deliverBookingTicketWithFallback({
      admin,
      appointmentId,
      patientId: patient.id,
      fullName: patient.full_name,
      whatsapp: patient.whatsapp,
      magicToken: patient.magic_token,
      pinLast4: patient.pin_last4,
      slotStart: appt.slot_start,
      serviceKey: serviceMeta.serviceKey,
      sessionFormat: serviceMeta.format,
      notes: appt.notes,
      sendWaNotification: true,
      existingQueueId: existingQueue?.id || null,
    });

    return NextResponse.json({
      success: waDelivery.sent,
      appointment_id: appointmentId,
      wa_delivery: {
        sent: waDelivery.sent,
        status: waDelivery.status,
        error_detail: waDelivery.error_detail,
        manual_wa_fallback_url: waDelivery.manual_wa_fallback_url,
        ticket_url: waDelivery.ticket_url,
        ticket_text: waDelivery.ticket_text,
      },
    });
  } catch (err) {
    console.error('[Resend Ticket API] Unexpected error:', err);
    return NextResponse.json(
      { error: (err as Error).message || 'Gagal mengirim ulang tiket WhatsApp.' },
      { status: 500 }
    );
  }
}
