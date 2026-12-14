import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  formatWITADateTime,
  getWITAParts,
  createWITAISOString,
} from '@/lib/utils/timezone';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';
import {
  buildPreVisitReminderInserts,
  type WAQueueInsertRow,
} from '@/lib/wa/reminders';
import {
  inferSlotDurationMinutes,
  parseAppointmentServiceMeta,
} from '@/lib/utils/service-meta';
import { hasActiveSlotCollision } from '@/lib/appointments/repeat-booking';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const appointmentId = url.searchParams.get('appointment_id') || '';
    const magicToken = url.searchParams.get('token') || '';

    if (!appointmentId || !magicToken) {
      return NextResponse.json(
        { error: 'appointment_id dan token wajib disertakan.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: appointment, error } = await admin
      .from('appointments')
      .select('id, package_type, notes, status, slot_start, patients(full_name, magic_token)')
      .eq('id', appointmentId)
      .single();

    if (error || !appointment) {
      return NextResponse.json({ error: 'Jadwal tidak ditemukan.' }, { status: 404 });
    }

    const patient = appointment.patients as unknown as {
      full_name: string;
      magic_token: string;
    } | null;

    if (!patient || patient.magic_token !== magicToken) {
      return NextResponse.json({ error: 'Token tidak sesuai.' }, { status: 403 });
    }

    const serviceMeta = parseAppointmentServiceMeta({
      package_type: appointment.package_type,
      notes: appointment.notes,
      slot_start: appointment.slot_start,
    });

    return NextResponse.json({
      success: true,
      service_category: serviceMeta.category,
      service_label: serviceMeta.shortLabel,
      session_format: serviceMeta.format,
      current_slot_start: appointment.slot_start,
      patient_name: patient.full_name,
    });
  } catch (err) {
    console.error('[Reschedule GET] Error:', err);
    return NextResponse.json({ error: 'Gagal memuat info jadwal.' }, { status: 500 });
  }
}

const RescheduleSchema = z.object({
  appointment_id: z.string().uuid('ID reservasi tidak valid'),
  magic_token: z.string().min(6, 'Token pasien tidak valid'),
  new_slot_start: z.string().min(10, 'Waktu slot baru tidak valid'),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = RescheduleSchema.parse(json);

    const admin = createAdminClient();

    // 1. Verify appointment and ownership via magic_token
    const { data: appointment, error: fetchError } = await admin
      .from('appointments')
      .select('id, patient_id, package_type, notes, status, slot_start, patients(id, full_name, whatsapp, magic_token, pin_last4)')
      .eq('id', payload.appointment_id)
      .single();

    if (fetchError || !appointment) {
      return NextResponse.json(
        { error: 'Jadwal reservasi tidak ditemukan.', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const patient = appointment.patients as unknown as {
      id: string;
      full_name: string;
      whatsapp: string;
      magic_token: string;
      pin_last4: string;
    };

    if (!patient || patient.magic_token !== payload.magic_token) {
      return NextResponse.json(
        { error: 'Akses ditolak: Token verifikasi pasien tidak sesuai.', code: 'UNAUTHORIZED' },
        { status: 403 }
      );
    }

    // 2. Calculate new slot_end (+60 minutes)
    const newStartDate = new Date(payload.new_slot_start);
    if (isNaN(newStartDate.getTime())) {
      return NextResponse.json(
        { error: 'Format tanggal slot baru tidak valid.', code: 'INVALID_DATE' },
        { status: 400 }
      );
    }

    const serviceMeta = parseAppointmentServiceMeta({
      package_type: appointment.package_type,
      notes: appointment.notes,
      slot_start: payload.new_slot_start,
    });
    const durationMinutes = inferSlotDurationMinutes(newStartDate, serviceMeta.serviceKey);
    const newEndDate = new Date(newStartDate.getTime() + durationMinutes * 60 * 1000);
    const endParts = getWITAParts(newEndDate);
    const newSlotEndIso = createWITAISOString(
      endParts.year,
      endParts.month,
      endParts.day,
      endParts.hour,
      endParts.minute,
      0
    );

    // 3. Real-time interval collision check (exclude this appointment ID), then atomically update slot
    const hasCollision = await hasActiveSlotCollision(
      admin,
      payload.new_slot_start,
      newSlotEndIso,
      { excludeAppointmentId: payload.appointment_id }
    );
    if (hasCollision) {
      return NextResponse.json(
        {
          error: 'Maaf, slot jam baru ini berbenturan dengan jadwal pasien lain. Silakan pilih jam kosong lainnya.',
          code: 'SLOT_ALREADY_BOOKED',
        },
        { status: 409 }
      );
    }

    const { data: updatedAppt, error: updateError } = await admin
      .from('appointments')
      .update({
        slot_start: payload.new_slot_start,
        slot_end: newSlotEndIso,
        status: 'BOOKED',
      })
      .eq('id', payload.appointment_id)
      .select('id, slot_start, slot_end, status')
      .single();

    if (updateError) {
      if (
        updateError.code === '23505' ||
        updateError.message?.includes('idx_unique_active_slot') ||
        updateError.message?.toLowerCase().includes('unique')
      ) {
        return NextResponse.json(
          {
            error: 'Maaf, slot jam baru ini baru saja diambil pasien lain. Silakan pilih jam kosong lainnya.',
            code: 'SLOT_ALREADY_BOOKED',
          },
          { status: 409 }
        );
      }

      console.error('[Reschedule API] Update error:', updateError);
      return NextResponse.json(
        { error: 'Gagal memperbarui jadwal reservasi.' },
        { status: 500 }
      );
    }

    // 4. Cancel previous pending wa_queue messages for this appointment
    await admin
      .from('wa_queue')
      .update({ status: 'CANCELLED' })
      .eq('appointment_id', payload.appointment_id)
      .eq('status', 'PENDING');

    // 5. Enqueue new WA notifications for the rescheduled appointment (100% Fonnte Free safe: ZERO https:// URLs)
    const formattedDateTime = formatWITADateTime(newStartDate);
    const nowMs = Date.now();

    const rescheduleMsg = `Halo *${patient.full_name}*, jadwal ${serviceMeta.category === 'HIPNOTERAPI' ? 'Konseling & Hipnoterapi Klinis' : 'terapi'} Anda di *Ruang Pulih Makassar* telah berhasil DIUBAH (Reschedule):

*Jadwal Baru:* ${formattedDateTime}
*${serviceMeta.format === 'ONLINE' ? 'Format:* Online via Video Call' : 'Lokasi Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Cari "Ruang Pulih Makassar" di Google Maps)'}
*Paket:* ${serviceMeta.label}

Catatan: Tidak perlu mengisi formulir dari HP — pemeriksaan & pendataan keluhan dilakukan langsung saat sesi dimulai. Mohon hadir 10 menit lebih awal.

Sampai jumpa di Ruang Pulih Makassar!`;

    const newWaQueue: WAQueueInsertRow[] = [
      {
        appointment_id: payload.appointment_id,
        patient_id: patient.id,
        trigger_type: 'BOOKING',
        scheduled_for: new Date(nowMs).toISOString(),
        message_body: rescheduleMsg,
        status: 'PENDING',
        retry_count: 0,
      },
      ...buildPreVisitReminderInserts({
        appointmentId: payload.appointment_id,
        patientId: patient.id,
        fullName: patient.full_name,
        slotStart: payload.new_slot_start,
        serviceCategory: serviceMeta.category,
        sessionFormat: serviceMeta.format,
        packageType: appointment.package_type,
        notes: appointment.notes,
        nowMs,
        hasBookingTicket: true,
      }),
    ];

    let rescheduleQueueId: string | null = null;
    try {
      const { data: insertedQueue, error: insertQueueError } = await admin
        .from('wa_queue')
        .insert(newWaQueue)
        .select('id, trigger_type');

      if (!insertQueueError && insertedQueue) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const bookingRow = (insertedQueue as any[]).find((q) => q.trigger_type === 'BOOKING');
        if (bookingRow) {
          rescheduleQueueId = bookingRow.id;
        }
      }
    } catch (waErr) {
      console.warn('[Reschedule API] Failed to re-queue WA messages:', waErr);
    }

    // Instant WA Delivery for Rescheduled Booking (Non-blocking, max 4s timeout)
    if (process.env.FONNTE_TOKEN && rescheduleQueueId) {
      try {
        const sendResult = await sendWhatsAppViaFonnte({
          target: patient.whatsapp,
          message: rescheduleMsg,
          timeoutMs: 4000,
        });

        if (sendResult.success) {
          await admin
            .from('wa_queue')
            .update({
              status: 'SENT',
              sent_at: new Date().toISOString(),
            })
            .eq('id', rescheduleQueueId);
        } else {
          await admin
            .from('wa_queue')
            .update({
              last_error: sendResult.error || 'Instant reschedule send failed, scheduled for cron retry',
            })
            .eq('id', rescheduleQueueId);
        }
      } catch (instantErr) {
        console.warn('[Reschedule API] Instant WA send error (will retry via cron):', instantErr);
        await admin
          .from('wa_queue')
          .update({
            last_error: (instantErr as Error).message || 'Instant reschedule send exception',
          })
          .eq('id', rescheduleQueueId);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Jadwal berhasil dipindahkan.',
      appointment: {
        id: updatedAppt.id,
        slot_start: updatedAppt.slot_start,
        slot_end: updatedAppt.slot_end,
        time_formatted: formattedDateTime,
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi form gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Reschedule API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat mengubah jadwal.' },
      { status: 500 }
    );
  }
}
