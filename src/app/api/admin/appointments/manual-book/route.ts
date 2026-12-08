import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  formatWITADateTime,
  getWITAParts,
  createWITAISOString,
} from '@/lib/utils/timezone';
import {
  inferSlotDurationMinutes,
  SERVICE_PACKAGE_CATALOG,
  toDbPackageType,
  type ServicePackageKey,
  type SessionFormat,
} from '@/lib/utils/service-meta';
import {
  countActivePatientVisits,
  encodeRepeatBookingNotes,
  hasActiveSlotCollision,
  resolveOrCreatePatientForBooking,
} from '@/lib/appointments/repeat-booking';
import { buildPreVisitReminderInserts } from '@/lib/wa/reminders';
import { deliverBookingTicketWithFallback } from '@/lib/wa/ticket-delivery';
import { syncAppointmentToDualClinic } from '@/lib/clinic/dual-clinic';

export const dynamic = 'force-dynamic';

const ManualBookSchema = z
  .object({
    patient_id: z.string().uuid().optional().nullable(),
    full_name: z.string().min(2, 'Nama lengkap minimal 2 karakter'),
    whatsapp: z.string().min(8, 'Nomor WhatsApp tidak valid').optional(),
    wa_number: z.string().min(8, 'Nomor WhatsApp tidak valid').optional(),
    age: z.coerce
      .number()
      .min(1, 'Usia minimal 1 tahun')
      .max(120, 'Usia maksimal 120 tahun')
      .optional()
      .nullable(),
    address: z.string().optional().nullable(),
    complaint_summary: z.string().optional().nullable(),
    package_type: z
      .enum([
        'SINGLE_150K',
        'PACKAGE_3X_400K',
        'HIPNOTERAPI_KONSULTASI',
        'HIPNOTERAPI_LENGKAP',
        'HIPNOTERAPI_PAKET_3',
      ])
      .default('SINGLE_150K'),
    session_format: z.enum(['OFFLINE', 'ONLINE']).optional().default('OFFLINE'),
    slot_start: z.string().min(10, 'Waktu slot tidak valid'),
    send_wa_notification: z.boolean().optional().default(true),
    is_package_session: z.boolean().optional().default(false),
    package_note: z.string().max(160).optional().nullable(),
  })
  .refine((data) => Boolean(data.whatsapp || data.wa_number), {
    message: 'Nomor WhatsApp wajib diisi.',
    path: ['whatsapp'],
  });

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = ManualBookSchema.parse(json);
    const rawWhatsapp = payload.whatsapp || payload.wa_number || '';

    // 1. Validate & calculate slot_end in WITA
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

    // 2. Real-time Slot Overlap Protection (prevents double-booking even on overlapping sessions)
    const hasCollision = await hasActiveSlotCollision(admin, payload.slot_start, slotEndIso);
    if (hasCollision) {
      return NextResponse.json(
        {
          error: 'Slot sesi ini sudah terisi pasien lain. Pilih tanggal atau sesi lain.',
          code: 'SLOT_ALREADY_BOOKED',
        },
        { status: 409 }
      );
    }

    // 3. Anti-Duplicate Patient Resolution (explicit patient_id OR normalized WA 628...)
    let resolvedPatient;
    try {
      resolvedPatient = await resolveOrCreatePatientForBooking(admin, {
        patientId: payload.patient_id,
        allowPatientIdLookup: true,
        fullName: payload.full_name,
        whatsapp: rawWhatsapp,
        age: payload.age,
        address: payload.address,
      });
    } catch (resolveErr) {
      const errObj = resolveErr as Error & { code?: string; status?: number };
      return NextResponse.json(
        { error: errObj.message, code: errObj.code || 'PATIENT_RESOLUTION_FAILED' },
        { status: errObj.status || 400 }
      );
    }

    const { patientId, magicToken, normalizedPhone, pinLast4, fullName: resolvedName } =
      resolvedPatient;

    // 4. Compute visit_number (kunjungan ke-N) & encode safe notes tag
    const existingVisits = await countActivePatientVisits(admin, patientId);
    const visitNumber = existingVisits + 1;
    const isPackageSession = Boolean(payload.is_package_session);
    const resolvedPackageNote =
      payload.package_note?.trim() ||
      (isPackageSession ? `Paket 3 Sesi — Sesi ke-${visitNumber} (Sudah Lunas)` : null);

    const taggedNotes = encodeRepeatBookingNotes({
      complaintSummary: payload.complaint_summary || null,
      serviceKey,
      sessionFormat,
      visitNumber,
      isPackageSession,
      packageNote: resolvedPackageNote,
    });

    // 5. Insert Appointment with DB-safe package_type & anti-double-booking index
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
        utm_source: visitNumber >= 2 ? 'Repeat Pasien' : 'Manual WA',
        utm_campaign: visitNumber >= 2 ? 'admin_followup' : 'admin_panel',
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

    // 5b. Dual-Clinic V3 Auto-Routing & Isolated Domain Patient Sync (fail-safe if migration 008 not yet applied)
    const dualClinicSync = await syncAppointmentToDualClinic(admin, {
      appointmentId,
      legacyPatientId: patientId,
      fullName: resolvedName,
      waNumber: normalizedPhone,
      age: payload.age ?? null,
      serviceKey,
      packageType: toDbPackageType(serviceKey),
      notes: taggedNotes,
      slotStart: payload.slot_start,
    });
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

    // 6. Enqueue H_MINUS_1 & H_MINUS_2H reminders
    const preVisitReminders = buildPreVisitReminderInserts({
      appointmentId,
      patientId,
      fullName: resolvedName,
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

    // 7. Synchronous awaited digital booking ticket delivery + honest wa_delivery status
    const waDelivery = await deliverBookingTicketWithFallback({
      admin,
      appointmentId,
      patientId,
      fullName: resolvedName,
      whatsapp: normalizedPhone,
      magicToken,
      pinLast4,
      slotStart: payload.slot_start,
      serviceKey,
      sessionFormat,
      notes: taggedNotes,
      isPackageSession,
      packageNote: resolvedPackageNote,
      visitNumber,
      sendWaNotification: payload.send_wa_notification,
    });

    return NextResponse.json(
      {
        success: true,
        appointment: {
          ...appointment,
          clinic_domain: dualClinicSync.clinicDomain,
          domain_patient_id: dualClinicSync.domainPatientId,
        },
        clinic_domain: dualClinicSync.clinicDomain,
        domain_mrn: dualClinicSync.mrn,
        visit_number: visitNumber,
        is_package_session: isPackageSession,
        package_note: resolvedPackageNote,
        patient: {
          id: patientId,
          full_name: resolvedName,
          whatsapp: normalizedPhone,
          wa_number: normalizedPhone,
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
