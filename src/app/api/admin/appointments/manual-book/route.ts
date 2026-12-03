import { NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import {
  formatWITADateTime,
  getWITAParts,
  createWITAISOString,
} from '@/lib/utils/timezone';
import {
  encodeServiceNotes,
  inferSlotDurationMinutes,
  SERVICE_PACKAGE_CATALOG,
  toDbPackageType,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import { buildPreVisitReminderInserts } from '@/lib/wa/reminders';
import { deliverBookingTicketWithFallback } from '@/lib/wa/ticket-delivery';

export const dynamic = 'force-dynamic';

const ManualBookSchema = z.object({
  patient_id: z.string().uuid().optional().nullable(),
  full_name: z.string().min(2, 'Nama lengkap minimal 2 karakter'),
  whatsapp: z.string().min(8, 'Nomor WhatsApp tidak valid'),
  age: z.coerce.number().min(1, 'Usia minimal 1 tahun').max(120, 'Usia maksimal 120 tahun').optional().nullable(),
  address: z.string().optional().nullable(),
  complaint_summary: z.string().optional().nullable(),
  package_type: z.enum([
    'SINGLE_150K',
    'PACKAGE_3X_400K',
    'HIPNOTERAPI_KONSULTASI',
    'HIPNOTERAPI_LENGKAP',
    'HIPNOTERAPI_PAKET_3',
  ]),
  session_format: z.enum(['OFFLINE', 'ONLINE']).optional().default('OFFLINE'),
  slot_start: z.string().min(10, 'Waktu slot tidak valid'),
  send_wa_notification: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = ManualBookSchema.parse(json);

    // 1. Normalize Indonesian Phone Number strictly to 628...
    const phoneResult = normalizeIndonesianPhone(payload.whatsapp);
    if (!phoneResult.isValid) {
      return NextResponse.json(
        {
          error: 'Nomor WhatsApp tidak valid. Gunakan format nomor handphone Indonesia (contoh: 081234567890).',
          code: 'INVALID_PHONE_NUMBER',
        },
        { status: 400 }
      );
    }

    const normalizedPhone = phoneResult.normalized;
    const pinLast4 = phoneResult.pin_last4;

    // 2. Validate & calculate slot_end in WITA
    const slotStartDate = new Date(payload.slot_start);
    if (isNaN(slotStartDate.getTime())) {
      return NextResponse.json(
        { error: 'Format tanggal/jam slot tidak valid.', code: 'INVALID_DATE' },
        { status: 400 }
      );
    }

    const serviceKey = payload.package_type as ServicePackageKey;
    const serviceDef = SERVICE_PACKAGE_CATALOG[serviceKey];
    const sessionFormat: SessionFormat =
      serviceDef.category === 'HIPNOTERAPI' ? payload.session_format : 'OFFLINE';
    const durationMinutes = inferSlotDurationMinutes(slotStartDate, serviceKey);

    const slotEndDate = new Date(slotStartDate.getTime() + durationMinutes * 60 * 1000);
    const slotEndParts = getWITAParts(slotEndDate);
    const slotEndIso = createWITAISOString(
      slotEndParts.year,
      slotEndParts.month,
      slotEndParts.day,
      slotEndParts.hour,
      slotEndParts.minute,
      0
    );

    const admin = createAdminClient();

    // 3. Find or Create/Update Patient
    let patientId: string;
    let magicToken: string;

    if (payload.patient_id) {
      const { data: existingById, error: fetchErr } = await admin
        .from('patients')
        .select('id, magic_token, whatsapp')
        .eq('id', payload.patient_id)
        .maybeSingle();

      if (fetchErr || !existingById) {
        return NextResponse.json(
          { error: 'Data pasien yang dipilih tidak ditemukan.', code: 'PATIENT_NOT_FOUND' },
          { status: 404 }
        );
      }

      patientId = existingById.id;
      magicToken = existingById.magic_token;

      await admin
        .from('patients')
        .update({
          full_name: payload.full_name,
          age: payload.age ?? null,
          address: payload.address ?? null,
          whatsapp: normalizedPhone,
          pin_last4: pinLast4,
        })
        .eq('id', patientId);
    } else {
      const { data: existingByPhone } = await admin
        .from('patients')
        .select('id, magic_token')
        .eq('whatsapp', normalizedPhone)
        .maybeSingle();

      if (existingByPhone) {
        patientId = existingByPhone.id;
        magicToken = existingByPhone.magic_token;

        await admin
          .from('patients')
          .update({
            full_name: payload.full_name,
            age: payload.age ?? null,
            address: payload.address ?? null,
            pin_last4: pinLast4,
          })
          .eq('id', patientId);
      } else {
        magicToken = `rp-${crypto.randomBytes(8).toString('hex')}`;
        const { data: newPatient, error: createErr } = await admin
          .from('patients')
          .insert({
            full_name: payload.full_name,
            age: payload.age ?? null,
            whatsapp: normalizedPhone,
            address: payload.address ?? null,
            magic_token: magicToken,
            pin_last4: pinLast4,
          })
          .select('id')
          .single();

        if (createErr || !newPatient) {
          console.error('[Admin Manual Book] Failed to create patient:', createErr);
          return NextResponse.json(
            { error: 'Gagal membuat data pasien baru.' },
            { status: 500 }
          );
        }

        patientId = newPatient.id;
      }
    }

    // 4. Insert Appointment with DB-safe package_type & tagged notes
    const taggedNotes = encodeServiceNotes(
      payload.complaint_summary || null,
      serviceKey,
      sessionFormat
    );

    const { data: appointment, error: apptError } = await admin
      .from('appointments')
      .insert({
        patient_id: patientId,
        lead_id: null,
        slot_start: payload.slot_start,
        slot_end: slotEndIso,
        package_type: toDbPackageType(serviceKey),
        status: 'CONFIRMED',
        amount_paid_idr: 0,
        notes: taggedNotes,
        utm_source: 'Manual WA',
        utm_campaign: 'admin_panel',
      })
      .select('id, patient_id, slot_start, slot_end, package_type, status, notes, created_at')
      .single();

    if (apptError) {
      if (
        apptError.code === '23505' ||
        apptError.message?.includes('idx_unique_active_slot') ||
        apptError.message?.toLowerCase().includes('unique')
      ) {
        return NextResponse.json(
          {
            error: 'Slot sesi ini sudah terisi pasien lain. Pilih tanggal atau sesi lain.',
            code: 'SLOT_ALREADY_BOOKED',
          },
          { status: 409 }
        );
      }

      console.error('[Admin Manual Book] Insert appointment error:', apptError);
      return NextResponse.json(
        { error: 'Gagal menyimpan reservasi jadwal.', details: apptError.message },
        { status: 500 }
      );
    }

    const appointmentId = appointment.id;
    const nowMs = Date.now();
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

    // 5. Enqueue H_MINUS_1 & H_MINUS_2H reminders
    const preVisitReminders = buildPreVisitReminderInserts({
      appointmentId,
      patientId,
      fullName: payload.full_name,
      slotStart: payload.slot_start,
      serviceCategory: serviceDef.category,
      sessionFormat,
      packageType: toDbPackageType(serviceKey),
      notes: taggedNotes,
      nowMs,
      gmapsUrl,
      hasBookingTicket: payload.send_wa_notification,
    });

    if (preVisitReminders.length > 0) {
      await admin.from('wa_queue').insert(preVisitReminders);
    }

    // 6. Synchronous awaited digital booking ticket delivery + honest wa_delivery status
    const waDelivery = await deliverBookingTicketWithFallback({
      admin,
      appointmentId,
      patientId,
      fullName: payload.full_name,
      whatsapp: normalizedPhone,
      magicToken,
      pinLast4,
      slotStart: payload.slot_start,
      serviceKey,
      sessionFormat,
      notes: taggedNotes,
      sendWaNotification: payload.send_wa_notification,
    });

    return NextResponse.json(
      {
        success: true,
        appointment,
        patient: {
          id: patientId,
          full_name: payload.full_name,
          whatsapp: normalizedPhone,
          magic_token: magicToken,
          pin_last4: pinLast4,
        },
        time_formatted: formatWITADateTime(slotStartDate),
        wa_queued: preVisitReminders.length > 0 || waDelivery.status !== 'SKIPPED',
        wa_sent_instant: waDelivery.sent,
        wa_delivery: {
          sent: waDelivery.sent,
          status: waDelivery.status,
          error_detail: waDelivery.error_detail,
          manual_wa_fallback_url: waDelivery.manual_wa_fallback_url,
          ticket_url: waDelivery.ticket_url,
          ticket_text: waDelivery.ticket_text,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi input gagal.', details: err.errors },
        { status: 400 }
      );
    }

    console.error('[Admin Manual Book] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat menyimpan jadwal manual.' },
      { status: 500 }
    );
  }
}
