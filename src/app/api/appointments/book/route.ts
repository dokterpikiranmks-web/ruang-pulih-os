import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient, createClient } from '@/lib/supabase/server';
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

const BookAppointmentSchema = z
  .object({
    patient_id: z.string().uuid().optional().nullable(),
    lead_id: z.string().optional().nullable(),
    full_name: z.string().min(2, 'Nama lengkap minimal 2 karakter'),
    age: z.coerce
      .number()
      .min(1, 'Usia minimal 1 tahun')
      .max(120, 'Usia maksimal 120 tahun')
      .optional()
      .default(45),
    whatsapp: z.string().min(8, 'Nomor WhatsApp tidak valid').optional(),
    wa_number: z.string().min(8, 'Nomor WhatsApp tidak valid').optional(),
    address: z.string().optional().default('Makassar'),
    complaint_summary: z.string().optional().default('Asesmen langsung di klinik'),
    package_type: z
      .enum([
        'SINGLE_150K',
        'PACKAGE_3X_400K',
        'SINGLE_SESSION',
        'PACKAGE_3_SESSIONS',
        'HIPNOTERAPI_KONSULTASI',
        'HIPNOTERAPI_LENGKAP',
        'HIPNOTERAPI_PAKET_3',
      ])
      .optional()
      .default('SINGLE_150K'),
    service_key: z
      .enum([
        'SINGLE_150K',
        'PACKAGE_3X_400K',
        'HIPNOTERAPI_KONSULTASI',
        'HIPNOTERAPI_LENGKAP',
        'HIPNOTERAPI_PAKET_3',
      ])
      .optional(),
    session_format: z.enum(['OFFLINE', 'ONLINE']).optional().default('OFFLINE'),
    slot_start: z.string().min(10, 'Waktu slot tidak valid'),
    disclaimer_accepted: z.boolean().optional(),
    is_package_session: z.boolean().optional().default(false),
    package_note: z.string().max(160).optional().nullable(),
    send_wa_notification: z.boolean().optional().default(true),
    utm_source: z.string().optional().nullable(),
    utm_medium: z.string().optional().nullable(),
    utm_campaign: z.string().optional().nullable(),
    utm_content: z.string().optional().nullable(),
    fbclid: z.string().optional().nullable(),
  })
  .refine((data) => Boolean(data.whatsapp || data.wa_number), {
    message: 'Nomor WhatsApp wajib diisi.',
    path: ['whatsapp'],
  });

function resolveServiceKey(
  serviceKey?: ServicePackageKey,
  packageType?: string
): ServicePackageKey {
  if (serviceKey && serviceKey in SERVICE_PACKAGE_CATALOG) {
    return serviceKey;
  }
  if (packageType === 'PACKAGE_3_SESSIONS' || packageType === 'PACKAGE_3X_400K') {
    return 'PACKAGE_3X_400K';
  }
  if (packageType && packageType in SERVICE_PACKAGE_CATALOG) {
    return packageType as ServicePackageKey;
  }
  return 'SINGLE_150K';
}

async function isAuthenticatedAdminSession(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return false;

    const adminEmailsEnv = process.env.ADMIN_EMAILS;
    if (adminEmailsEnv && user.email) {
      const allowedEmails = adminEmailsEnv.split(',').map((e) => e.trim().toLowerCase());
      return allowedEmails.includes(user.email.toLowerCase());
    }
    return true;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = BookAppointmentSchema.parse(json);
    const rawWhatsapp = payload.whatsapp || payload.wa_number || '';

    // Check whether this call comes from an authenticated practitioner in /admin
    const isAdminCaller =
      Boolean(payload.patient_id || payload.is_package_session || payload.package_note)
        ? await isAuthenticatedAdminSession()
        : false;

    // 1. Mandatory Disclaimer Check (required for all public bookings)
    if (!isAdminCaller && payload.disclaimer_accepted !== true) {
      return NextResponse.json(
        {
          error: 'Persetujuan disclaimer wajib dicentang sebelum melakukan reservasi jadwal.',
          code: 'DISCLAIMER_REQUIRED',
        },
        { status: 400 }
      );
    }

    const resolvedServiceKey = resolveServiceKey(payload.service_key, payload.package_type);
    const serviceDef = SERVICE_PACKAGE_CATALOG[resolvedServiceKey];
    const dbPackageType = toDbPackageType(resolvedServiceKey);
    const resolvedFormat: SessionFormat =
      serviceDef.category === 'HIPNOTERAPI' ? payload.session_format : 'OFFLINE';

    const cleanAddress = (payload.address || '').trim() || 'Makassar';
    const cleanComplaint = (payload.complaint_summary || '').trim() || 'Asesmen langsung di klinik';

    // 2. Calculate slot_end based on service duration
    const slotStartDate = new Date(payload.slot_start);
    if (isNaN(slotStartDate.getTime())) {
      return NextResponse.json(
        { error: 'Format tanggal/jam slot tidak valid.', code: 'INVALID_DATE' },
        { status: 400 }
      );
    }

    const durationMins = inferSlotDurationMinutes(slotStartDate, resolvedServiceKey);
    const slotEndDate = new Date(slotStartDate.getTime() + durationMins * 60 * 1000);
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

    // 3. Real-time Slot Overlap Protection
    const hasCollision = await hasActiveSlotCollision(admin, payload.slot_start, slotEndIso);
    if (hasCollision) {
      return NextResponse.json(
        {
          error: 'Maaf, slot jam ini baru saja diambil pasien lain. Silakan pilih jam kosong lainnya.',
          code: 'SLOT_ALREADY_BOOKED',
        },
        { status: 409 }
      );
    }

    // 4. Anti-Duplicate Patient Resolution
    //    - Admin caller with patient_id -> reuses exact patient_id
    //    - Public caller -> strictly matches normalized 628... WA without leaking existing PII
    let resolvedPatient;
    try {
      resolvedPatient = await resolveOrCreatePatientForBooking(admin, {
        patientId: isAdminCaller ? payload.patient_id : null,
        allowPatientIdLookup: isAdminCaller,
        fullName: payload.full_name,
        whatsapp: rawWhatsapp,
        age: payload.age,
        address: cleanAddress,
      });
    } catch (resolveErr) {
      const errObj = resolveErr as Error & { code?: string; status?: number };
      return NextResponse.json(
        { error: errObj.message, code: errObj.code || 'INVALID_PHONE_NUMBER' },
        { status: errObj.status || 400 }
      );
    }

    const { patientId, magicToken, normalizedPhone, pinLast4 } = resolvedPatient;

    // 5. Compute visit_number & safe package session metadata
    const existingVisits = await countActivePatientVisits(admin, patientId);
    const visitNumber = existingVisits + 1;
    const isPackageSession = isAdminCaller && Boolean(payload.is_package_session);
    const resolvedPackageNote = isAdminCaller
      ? payload.package_note?.trim() ||
        (isPackageSession ? `Paket 3 Sesi — Sesi ke-${visitNumber} (Sudah Lunas)` : null)
      : null;

    const encodedNotes = encodeRepeatBookingNotes({
      complaintSummary: cleanComplaint,
      serviceKey: resolvedServiceKey,
      sessionFormat: resolvedFormat,
      visitNumber,
      isPackageSession,
      packageNote: resolvedPackageNote,
    });

    // 6. Update leads_triage disclaimer acceptance and fetch UTM fallback if needed
    let utmSource = payload.utm_source || null;
    let utmMedium = payload.utm_medium || null;
    let utmCampaign = payload.utm_campaign || null;
    let utmContent = payload.utm_content || null;
    let fbclid = payload.fbclid || null;

    if (payload.lead_id) {
      const { data: leadData } = await admin
        .from('leads_triage')
        .select('utm_source, utm_medium, utm_campaign, utm_content, fbclid')
        .eq('id', payload.lead_id)
        .maybeSingle();

      if (leadData) {
        utmSource = utmSource || leadData.utm_source || null;
        utmMedium = utmMedium || leadData.utm_medium || null;
        utmCampaign = utmCampaign || leadData.utm_campaign || null;
        utmContent = utmContent || leadData.utm_content || null;
        fbclid = fbclid || leadData.fbclid || null;
      }

      await admin
        .from('leads_triage')
        .update({ disclaimer_accepted: true })
        .eq('id', payload.lead_id);
    }

    // 7. Insert Appointment with Anti-Double-Booking Protection
    const { data: appointment, error: apptError } = await admin
      .from('appointments')
      .insert({
        patient_id: patientId,
        lead_id: payload.lead_id || null,
        slot_start: payload.slot_start,
        slot_end: slotEndIso,
        package_type: dbPackageType,
        status: isAdminCaller ? 'CONFIRMED' : 'BOOKED',
        amount_paid_idr: 0,
        notes: encodedNotes,
        utm_source: utmSource || (isAdminCaller && visitNumber >= 2 ? 'Repeat Pasien' : null),
        utm_medium: utmMedium,
        utm_campaign: utmCampaign || (isAdminCaller && visitNumber >= 2 ? 'admin_followup' : null),
        utm_content: utmContent,
        fbclid: fbclid,
      })
      .select('id')
      .single();

    if (apptError) {
      if (
        apptError.code === '23505' ||
        apptError.message?.includes('idx_unique_active_slot') ||
        apptError.message?.toLowerCase().includes('unique')
      ) {
        return NextResponse.json(
          {
            error: 'Maaf, slot jam ini baru saja diambil pasien lain. Silakan pilih jam kosong lainnya.',
            code: 'SLOT_ALREADY_BOOKED',
          },
          { status: 409 }
        );
      }

      console.error('[Booking API] Appointment insert error:', apptError);
      return NextResponse.json(
        { error: 'Gagal memesan slot jadwal. Silakan coba lagi.' },
        { status: 500 }
      );
    }

    const appointmentId = appointment.id;
    const nowMs = Date.now();
    const formattedDateTime = formatWITADateTime(slotStartDate);

    // 7b. Dual-Clinic V3 Auto-Routing & Isolated Domain Patient Sync (fail-safe if migration 008 not yet applied)
    const dualClinicSync = await syncAppointmentToDualClinic(admin, {
      appointmentId,
      legacyPatientId: patientId,
      fullName: payload.full_name,
      waNumber: normalizedPhone,
      age: payload.age,
      serviceKey: resolvedServiceKey,
      packageType: dbPackageType,
      notes: encodedNotes,
      slotStart: payload.slot_start,
    });

    // 8. Enqueue H-1 / H-2h reminders and send sync BOOKING ticket via Fonnte Free-safe delivery
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

    const shouldSendTicket = isAdminCaller ? payload.send_wa_notification : true;

    try {
      const preVisitInserts = buildPreVisitReminderInserts({
        appointmentId,
        patientId,
        fullName: payload.full_name,
        slotStart: payload.slot_start,
        serviceCategory: serviceDef.category,
        sessionFormat: resolvedFormat,
        packageType: dbPackageType,
        notes: encodedNotes,
        nowMs,
        gmapsUrl,
        hasBookingTicket: shouldSendTicket,
      });
      if (preVisitInserts.length > 0) {
        await admin.from('wa_queue').insert(preVisitInserts);
      }
    } catch (waErr) {
      console.warn('[Booking API] Failed to enqueue WA reminders (non-blocking):', waErr);
    }

    const waDelivery = await deliverBookingTicketWithFallback({
      admin,
      appointmentId,
      patientId,
      fullName: payload.full_name,
      whatsapp: normalizedPhone,
      magicToken,
      pinLast4,
      slotStart: payload.slot_start,
      serviceKey: resolvedServiceKey,
      sessionFormat: resolvedFormat,
      notes: encodedNotes,
      isPackageSession,
      packageNote: resolvedPackageNote,
      visitNumber,
      sendWaNotification: shouldSendTicket,
    });

    return NextResponse.json(
      {
        success: true,
        booking: {
          appointment_id: appointmentId,
          patient_id: patientId,
          full_name: payload.full_name,
          whatsapp: normalizedPhone,
          package_type: dbPackageType,
          service_key: resolvedServiceKey,
          service_label: serviceDef.label,
          service_category: serviceDef.category,
          clinic_domain: dualClinicSync.clinicDomain,
          domain_patient_id: dualClinicSync.domainPatientId,
          domain_mrn: dualClinicSync.mrn,
          session_format: resolvedFormat,
          price_idr: isPackageSession ? 0 : serviceDef.priceIdr,
          is_package_session: isPackageSession,
          package_note: resolvedPackageNote,
          visit_number: visitNumber,
          duration_minutes: durationMins,
          slot_start: payload.slot_start,
          slot_end: slotEndIso,
          time_formatted: formattedDateTime,
          magic_token: magicToken,
          pin_last4: pinLast4,
          location: 'Jl. Batua Raya 10B No. 9, Makassar',
        },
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
        { error: 'Validasi form gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Booking API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan sistem saat memproses booking.' },
      { status: 500 }
    );
  }
}
