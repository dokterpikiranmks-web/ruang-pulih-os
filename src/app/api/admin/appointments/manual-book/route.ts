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
import {
  encodeUrgentAndComplaintModeNotes,
  resolveUrgentWitaTimestamp,
} from '@/lib/appointments/urgent-override';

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
    session_format: z.enum(['OFFLINE', 'ONLINE', 'HOMECARE']).optional().default('OFFLINE'),
    custom_price_idr: z.coerce
      .number()
      .int('Biaya homecare harus berupa angka bulat Rupiah.')
      .min(0, 'Biaya homecare tidak boleh negatif.')
      .optional()
      .nullable(),
    slot_start: z.string().optional().nullable(),
    is_urgent_override: z.boolean().optional().default(false),
    custom_date_wita: z.string().optional().nullable(),
    custom_time_wita: z.string().optional().nullable(),
    skip_wa_ticket: z.boolean().optional().default(false),
    complaint_mode: z.enum(['keluhan_baru', 'lanjutan']).optional().default('keluhan_baru'),
    send_wa_notification: z.boolean().optional().default(true),
    is_package_session: z.boolean().optional().default(false),
    package_note: z.string().max(160).optional().nullable(),
  })
  .refine((data) => Boolean(data.whatsapp || data.wa_number), {
    message: 'Nomor WhatsApp wajib diisi.',
    path: ['whatsapp'],
  })
  .refine(
    (data) =>
      data.is_urgent_override
        ? Boolean(data.custom_time_wita && data.custom_time_wita.trim().length >= 4)
        : Boolean(data.slot_start && data.slot_start.trim().length >= 10),
    {
      message: 'Jam WITA (custom_time_wita) wajib diisi untuk mode Urgent, atau pilih slot jadwal reguler.',
      path: ['slot_start'],
    }
  )
  .refine(
    (data) =>
      data.session_format !== 'HOMECARE' ||
      (typeof data.custom_price_idr === 'number' && Number.isFinite(data.custom_price_idr) && data.custom_price_idr >= 0),
    {
      message: 'Biaya homecare wajib diisi manual sesuai jarak lokasi pasien.',
      path: ['custom_price_idr'],
    }
  );

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = ManualBookSchema.parse(json);
    const rawWhatsapp = payload.whatsapp || payload.wa_number || '';

    // 1. Validate & calculate slot_start / slot_end in WITA
    const isUrgentOverride = Boolean(payload.is_urgent_override);
    let effectiveSlotStartIso = (payload.slot_start || '').trim();
    let slotStartDate: Date;

    if (isUrgentOverride) {
      const resolvedTime = resolveUrgentWitaTimestamp({
        customDateWita: payload.custom_date_wita,
        customTimeWita: payload.custom_time_wita,
        fallbackSlotStart: payload.slot_start,
      });
      if (!resolvedTime.ok) {
        return NextResponse.json(
          { error: resolvedTime.error, code: 'INVALID_URGENT_DATETIME' },
          { status: 400 }
        );
      }
      effectiveSlotStartIso = resolvedTime.slotStartIso;
      slotStartDate = resolvedTime.slotStartDate;
    } else {
      slotStartDate = new Date(effectiveSlotStartIso);
      if (isNaN(slotStartDate.getTime())) {
        return NextResponse.json(
          { error: 'Format tanggal/jam slot tidak valid.', code: 'INVALID_DATE' },
          { status: 400 }
        );
      }
    }

    const serviceKey = payload.package_type as ServicePackageKey;
    const serviceDef = SERVICE_PACKAGE_CATALOG[serviceKey];
    const sessionFormat: SessionFormat =
      payload.session_format === 'HOMECARE'
        ? 'HOMECARE'
        : serviceDef.category === 'HIPNOTERAPI'
        ? payload.session_format
        : 'OFFLINE';
    const customPriceIdr =
      sessionFormat === 'HOMECARE' && typeof payload.custom_price_idr === 'number'
        ? Math.round(payload.custom_price_idr)
        : null;
    const durationMinutes = isUrgentOverride
      ? serviceDef.defaultDurationMinutes
      : inferSlotDurationMinutes(slotStartDate, serviceKey);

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

    // 2. Real-time Slot Overlap Protection (skipped ONLY when authenticated admin sets is_urgent_override = true)
    if (!isUrgentOverride) {
      const hasCollision = await hasActiveSlotCollision(admin, effectiveSlotStartIso, slotEndIso);
      if (hasCollision) {
        return NextResponse.json(
          {
            error: 'Slot sesi ini sudah terisi pasien lain. Pilih tanggal atau sesi lain.',
            code: 'SLOT_ALREADY_BOOKED',
          },
          { status: 409 }
        );
      }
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

    const baseTaggedNotes = encodeRepeatBookingNotes({
      complaintSummary: payload.complaint_summary || null,
      serviceKey,
      sessionFormat,
      customPriceIdr,
      visitNumber,
      isPackageSession,
      packageNote: resolvedPackageNote,
    });
    const taggedNotes = encodeUrgentAndComplaintModeNotes(baseTaggedNotes, {
      isUrgentOverride,
      complaintMode: payload.complaint_mode,
    });

    // 5. Insert Appointment (for urgent override, offset seconds by +1..+59 if exact-second idx_unique_active_slot collides)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let appointment: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let apptError: any = null;
    let finalSlotStartIso = effectiveSlotStartIso;
    const maxAttempts = isUrgentOverride ? 15 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        const offsetDate = new Date(slotStartDate.getTime() + attempt * 1000);
        const p = getWITAParts(offsetDate);
        finalSlotStartIso = createWITAISOString(p.year, p.month, p.day, p.hour, p.minute, p.second);
      }

      const res = await admin
        .from('appointments')
        .insert({
          patient_id: patientId,
          lead_id: null,
          slot_start: finalSlotStartIso,
          slot_end: slotEndIso,
          package_type: toDbPackageType(serviceKey),
          status: 'CONFIRMED',
          amount_paid_idr: 0,
          notes: taggedNotes,
          utm_source: isUrgentOverride
            ? 'Urgent / Walk-in'
            : visitNumber >= 2
            ? 'Repeat Pasien'
            : 'Manual WA',
          utm_campaign: isUrgentOverride
            ? 'admin_urgent_override'
            : visitNumber >= 2
            ? 'admin_followup'
            : 'admin_panel',
        })
        .select('id, patient_id, slot_start, slot_end, package_type, status, notes, created_at')
        .single();

      appointment = res.data;
      apptError = res.error;

      if (!apptError && appointment) break;

      const isUniqueViolation =
        apptError?.code === '23505' ||
        apptError?.message?.includes('idx_unique_active_slot') ||
        apptError?.message?.toLowerCase().includes('unique');

      if (!isUrgentOverride || !isUniqueViolation) {
        break;
      }
    }

    if (apptError || !appointment) {
      if (
        apptError?.code === '23505' ||
        apptError?.message?.includes('idx_unique_active_slot') ||
        apptError?.message?.toLowerCase().includes('unique')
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
        { error: 'Gagal menyimpan reservasi jadwal.', details: apptError?.message },
        { status: 500 }
      );
    }

    const appointmentId = appointment.id;
    const nowMs = Date.now();
    const effectiveSendWa = !payload.skip_wa_ticket && payload.send_wa_notification;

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
      slotStart: finalSlotStartIso,
    });
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

    // 6. Enqueue H_MINUS_1 & H_MINUS_2H reminders (only if appointment is in the future and not walk-in skip)
    const isFutureAppointment = slotStartDate.getTime() > nowMs + 30 * 60 * 1000;
    const preVisitReminders =
      !payload.skip_wa_ticket && isFutureAppointment
        ? buildPreVisitReminderInserts({
            appointmentId,
            patientId,
            fullName: resolvedName,
            slotStart: finalSlotStartIso,
            serviceCategory: serviceDef.category,
            sessionFormat,
            packageType: toDbPackageType(serviceKey),
            notes: taggedNotes,
            nowMs,
            gmapsUrl,
            hasBookingTicket: effectiveSendWa,
          })
        : [];

    if (preVisitReminders.length > 0) {
      await admin.from('wa_queue').insert(preVisitReminders);
    }

    // 7. Synchronous awaited digital booking ticket delivery + honest wa_delivery status (skipped if skip_wa_ticket=true)
    const waDelivery = await deliverBookingTicketWithFallback({
      admin,
      appointmentId,
      patientId,
      fullName: resolvedName,
      whatsapp: normalizedPhone,
      magicToken,
      pinLast4,
      slotStart: finalSlotStartIso,
      serviceKey,
      sessionFormat,
      customPriceIdr,
      notes: taggedNotes,
      isPackageSession,
      packageNote: resolvedPackageNote,
      visitNumber,
      sendWaNotification: effectiveSendWa,
    });

    return NextResponse.json(
      {
        success: true,
        appointment_id: appointmentId,
        appointment: {
          ...appointment,
          clinic_domain: dualClinicSync.clinicDomain,
          domain_patient_id: dualClinicSync.domainPatientId,
        },
        clinic_domain: dualClinicSync.clinicDomain,
        domain_patient_id: dualClinicSync.domainPatientId,
        domain_mrn: dualClinicSync.mrn,
        is_urgent_override: isUrgentOverride,
        complaint_mode: payload.complaint_mode,
        skip_wa_ticket: Boolean(payload.skip_wa_ticket),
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
