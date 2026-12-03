import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  formatWITADateTime,
  getWITAParts,
  createWITAISOString,
} from '@/lib/utils/timezone';
import {
  encodeServiceNotes,
  inferSlotDurationMinutes,
  parseAppointmentServiceMeta,
  SERVICE_PACKAGE_CATALOG,
  toDbPackageType,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';
import {
  buildPreVisitReminderInserts,
  type WAQueueInsertRow,
} from '@/lib/wa/reminders';

export const dynamic = 'force-dynamic';

const EditAppointmentSchema = z.object({
  slot_start: z.string().min(10).optional(),
  status: z
    .enum(['BOOKED', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'RESCHEDULED', 'CANCELLED'])
    .optional(),
  complaint_summary: z.string().optional().nullable(),
  package_type: z
    .enum([
      'SINGLE_150K',
      'PACKAGE_3X_400K',
      'HIPNOTERAPI_KONSULTASI',
      'HIPNOTERAPI_LENGKAP',
      'HIPNOTERAPI_PAKET_3',
    ])
    .optional(),
  session_format: z.enum(['OFFLINE', 'ONLINE']).optional(),
  amount_paid_idr: z.number().int().min(0).optional(),
  notify_patient_wa: z.boolean().optional().default(false),
});

export async function PATCH(
  request: Request,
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

    const json = await request.json();
    const payload = EditAppointmentSchema.parse(json);

    const admin = createAdminClient();

    // 1. Fetch current appointment and patient
    const { data: currentAppt, error: fetchErr } = await admin
      .from('appointments')
      .select('id, patient_id, lead_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes, patients(id, full_name, whatsapp, magic_token, pin_last4)')
      .eq('id', appointmentId)
      .single();

    if (fetchErr || !currentAppt) {
      return NextResponse.json(
        { error: 'Jadwal reservasi tidak ditemukan.', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    const patient = currentAppt.patients as unknown as {
      id: string;
      full_name: string;
      whatsapp: string;
      magic_token: string;
      pin_last4: string;
    };

    const existingMeta = parseAppointmentServiceMeta({
      package_type: currentAppt.package_type,
      notes: currentAppt.notes,
      slot_start: currentAppt.slot_start,
    });

    const activeServiceKey: ServicePackageKey =
      (payload.package_type as ServicePackageKey | undefined) || existingMeta.serviceKey;
    const activeFormat: SessionFormat = payload.session_format || existingMeta.format;
    const activeServiceDef = SERVICE_PACKAGE_CATALOG[activeServiceKey];

    const updateData: {
      slot_start?: string;
      slot_end?: string;
      status?: 'BOOKED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'RESCHEDULED' | 'CANCELLED';
      notes?: string | null;
      package_type?: 'SINGLE_150K' | 'PACKAGE_3X_400K';
      amount_paid_idr?: number;
    } = {};

    let isSlotChanged = false;
    let slotStartDate: Date | null = null;

    // 2. Handle slot change
    if (payload.slot_start && payload.slot_start !== currentAppt.slot_start) {
      slotStartDate = new Date(payload.slot_start);
      if (isNaN(slotStartDate.getTime())) {
        return NextResponse.json(
          { error: 'Format tanggal slot baru tidak valid.', code: 'INVALID_DATE' },
          { status: 400 }
        );
      }

      const durationMinutes = inferSlotDurationMinutes(slotStartDate, activeServiceKey);
      const slotEndDate = new Date(slotStartDate.getTime() + durationMinutes * 60 * 1000);
      const endParts = getWITAParts(slotEndDate);
      const newSlotEndIso = createWITAISOString(
        endParts.year,
        endParts.month,
        endParts.day,
        endParts.hour,
        endParts.minute,
        0
      );

      updateData.slot_start = payload.slot_start;
      updateData.slot_end = newSlotEndIso;
      isSlotChanged = true;

      if (!payload.status) {
        updateData.status = 'CONFIRMED';
      }
    }

    // 3. Handle status change
    if (payload.status) {
      updateData.status = payload.status;
    }

    // 4. Handle other metadata fields
    if (payload.complaint_summary !== undefined || payload.package_type || payload.session_format) {
      const baseNote =
        payload.complaint_summary !== undefined
          ? payload.complaint_summary
          : existingMeta.cleanNotes;
      updateData.notes = encodeServiceNotes(baseNote, activeServiceKey, activeFormat);
    }

    if (payload.package_type) {
      updateData.package_type = toDbPackageType(activeServiceKey);
    }

    if (payload.amount_paid_idr !== undefined) {
      updateData.amount_paid_idr = payload.amount_paid_idr;
    } else if (payload.status === 'COMPLETED' && currentAppt.amount_paid_idr === 0) {
      updateData.amount_paid_idr = activeServiceDef.priceIdr;
    }

    // 5. Execute appointment update with collision check
    const { data: updatedAppt, error: updateErr } = await admin
      .from('appointments')
      .update(updateData)
      .eq('id', appointmentId)
      .select('id, patient_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes')
      .single();

    if (updateErr) {
      if (
        updateErr.code === '23505' ||
        updateErr.message?.includes('idx_unique_active_slot') ||
        updateErr.message?.toLowerCase().includes('unique')
      ) {
        return NextResponse.json(
          {
            error: 'Slot sesi ini sudah terisi pasien lain. Pilih tanggal atau sesi lain.',
            code: 'SLOT_ALREADY_BOOKED',
          },
          { status: 409 }
        );
      }

      console.error('[Admin Appointment Edit] Update error:', updateErr);
      return NextResponse.json(
        { error: 'Gagal memperbarui reservasi jadwal.', details: updateErr.message },
        { status: 500 }
      );
    }

    // 6. Handle Cancellation & Completion: cancel pending queue items
    if (updateData.status === 'CANCELLED' || updateData.status === 'NO_SHOW') {
      await admin
        .from('wa_queue')
        .update({
          status: 'CANCELLED',
          last_error: `Appointment berstatus ${updateData.status}. Antrean WA dibatalkan.`,
        })
        .eq('appointment_id', appointmentId)
        .eq('status', 'PENDING');
    } else if (updateData.status === 'COMPLETED') {
      await admin
        .from('wa_queue')
        .update({
          status: 'CANCELLED',
          last_error: 'Appointment telah COMPLETED. Reminder pra-kunjungan dibatalkan.',
        })
        .eq('appointment_id', appointmentId)
        .in('trigger_type', ['H_MINUS_1', 'H_MINUS_2H'])
        .eq('status', 'PENDING');
    }

    // 7. Handle Slot Change WA notifications & always re-enqueue H-1 / H-2h reminders
    let waNotified = false;
    if (isSlotChanged && slotStartDate) {
      await admin
        .from('wa_queue')
        .update({ status: 'CANCELLED', last_error: 'Jadwal dipindahkan oleh praktisi.' })
        .eq('appointment_id', appointmentId)
        .eq('status', 'PENDING');

      const nowMs = Date.now();
      const gmapsUrl =
        process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
        process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
        'https://maps.google.com/?q=Ruang+Pulih+Makassar';

      const newWaQueue: WAQueueInsertRow[] = [];
      let rescheduleMsg = '';

      if (payload.notify_patient_wa && patient?.whatsapp) {
        const formattedDateTime = formatWITADateTime(slotStartDate);
        const intakeUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://ruangpulihmakassar.com'}/intake/${patient.magic_token}`;

        rescheduleMsg = `Halo *${patient.full_name}*, jadwal ${activeServiceDef.category === 'HIPNOTERAPI' ? 'Konseling & Hipnoterapi Klinis' : 'terapi'} Anda di *Ruang Pulih Makassar* telah disesuaikan oleh praktisi:

📅 *Jadwal Baru:* ${formattedDateTime}
📍 *${activeFormat === 'ONLINE' ? 'Format:* Online Video Call' : `Alamat:* Jl. Batua Raya 10B No. 9, Makassar (Maps: ${gmapsUrl})`}
🏷️ *Paket:* ${activeServiceDef.label}

Silakan lengkapi pra-pemeriksaan mandiri Anda sebelum hadir:
🔗 ${intakeUrl} (PIN: ${patient.pin_last4})

Sampai jumpa di Ruang Pulih Makassar!`;

        newWaQueue.push({
          appointment_id: appointmentId,
          patient_id: patient.id,
          trigger_type: 'BOOKING',
          scheduled_for: new Date(nowMs).toISOString(),
          message_body: rescheduleMsg,
          status: 'PENDING',
          retry_count: 0,
        });
      }

      if (patient?.whatsapp) {
        newWaQueue.push(
          ...buildPreVisitReminderInserts({
            appointmentId,
            patientId: patient.id,
            fullName: patient.full_name,
            slotStart: payload.slot_start!,
            serviceCategory: activeServiceDef.category,
            sessionFormat: activeFormat,
            packageType: updatedAppt.package_type,
            notes: updatedAppt.notes,
            nowMs,
            gmapsUrl,
            hasBookingTicket: payload.notify_patient_wa,
          })
        );
      }

      if (newWaQueue.length > 0) {
        const { data: insertedQueue } = await admin
          .from('wa_queue')
          .insert(newWaQueue)
          .select('id, trigger_type');

        const bookingQueueItem = (insertedQueue || []).find((q) => q.trigger_type === 'BOOKING');
        if (payload.notify_patient_wa && bookingQueueItem && process.env.FONNTE_TOKEN && patient?.whatsapp) {
          try {
            const fonnteRes = await sendWhatsAppViaFonnte({
              target: patient.whatsapp,
              message: rescheduleMsg,
              timeoutMs: 4000,
            });
            if (fonnteRes.success) {
              await admin
                .from('wa_queue')
                .update({ status: 'SENT', sent_at: new Date().toISOString() })
                .eq('id', bookingQueueItem.id);
            }
          } catch (fErr) {
            console.warn('[Admin Appointment Edit] Fonnte send caught:', fErr);
          }
          waNotified = true;
        }
      }
    }

    return NextResponse.json({
      success: true,
      appointment: updatedAppt,
      wa_notified: waNotified,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi input gagal.', details: err.errors },
        { status: 400 }
      );
    }

    console.error('[Admin Appointment Edit] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat memperbarui reservasi.' },
      { status: 500 }
    );
  }
}
