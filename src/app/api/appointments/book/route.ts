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

const BookAppointmentSchema = z.object({
  lead_id: z.string().optional().nullable(),
  full_name: z.string().min(2, 'Nama lengkap minimal 2 karakter'),
  age: z.coerce.number().min(10, 'Usia minimal 10 tahun').max(100, 'Usia maksimal 100 tahun').optional().default(45),
  whatsapp: z.string().min(8, 'Nomor WhatsApp tidak valid'),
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
  disclaimer_accepted: z.boolean(),
  utm_source: z.string().optional().nullable(),
  utm_medium: z.string().optional().nullable(),
  utm_campaign: z.string().optional().nullable(),
  utm_content: z.string().optional().nullable(),
  fbclid: z.string().optional().nullable(),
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

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = BookAppointmentSchema.parse(json);

    // 1. Mandatory Disclaimer Check
    if (payload.disclaimer_accepted !== true) {
      return NextResponse.json(
        {
          error: 'Persetujuan disclaimer wajib dicentang sebelum melakukan reservasi jadwal.',
          code: 'DISCLAIMER_REQUIRED',
        },
        { status: 400 }
      );
    }

    // 2. Normalize Indonesian Phone Number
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

    const resolvedServiceKey = resolveServiceKey(payload.service_key, payload.package_type);
    const serviceDef = SERVICE_PACKAGE_CATALOG[resolvedServiceKey];
    const dbPackageType = toDbPackageType(resolvedServiceKey);
    const resolvedFormat: SessionFormat =
      serviceDef.category === 'HIPNOTERAPI' ? payload.session_format : 'OFFLINE';

    const cleanAddress = (payload.address || '').trim() || 'Makassar';
    const cleanComplaint = (payload.complaint_summary || '').trim() || 'Asesmen langsung di klinik';
    const encodedNotes = encodeServiceNotes(cleanComplaint, resolvedServiceKey, resolvedFormat);

    // 3. Calculate slot_end based on service duration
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

    // 4. Find or Create Patient record
    let patientId: string;
    let magicToken: string;

    const { data: existingPatient } = await admin
      .from('patients')
      .select('id, magic_token')
      .eq('whatsapp', normalizedPhone)
      .maybeSingle();

    if (existingPatient) {
      patientId = existingPatient.id;
      magicToken = existingPatient.magic_token;

      await admin
        .from('patients')
        .update({
          full_name: payload.full_name,
          age: payload.age,
          address: cleanAddress,
          pin_last4: pinLast4,
        })
        .eq('id', patientId);
    } else {
      magicToken = `rp-${crypto.randomBytes(8).toString('hex')}`;

      const { data: newPatient, error: patientCreateError } = await admin
        .from('patients')
        .insert({
          full_name: payload.full_name,
          age: payload.age,
          whatsapp: normalizedPhone,
          address: cleanAddress,
          magic_token: magicToken,
          pin_last4: pinLast4,
        })
        .select('id')
        .single();

      if (patientCreateError || !newPatient) {
        console.error('[Booking API] Failed to create patient:', patientCreateError);
        return NextResponse.json(
          { error: 'Gagal membuat profil pasien di sistem.' },
          { status: 500 }
        );
      }
      patientId = newPatient.id;
    }

    // 5. Update leads_triage disclaimer acceptance and fetch UTM fallback if needed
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

    // 6. Insert Appointment with Anti-Double-Booking Protection
    const { data: appointment, error: apptError } = await admin
      .from('appointments')
      .insert({
        patient_id: patientId,
        lead_id: payload.lead_id || null,
        slot_start: payload.slot_start,
        slot_end: slotEndIso,
        package_type: dbPackageType,
        status: 'BOOKED',
        amount_paid_idr: 0,
        notes: encodedNotes,
        utm_source: utmSource,
        utm_medium: utmMedium,
        utm_campaign: utmCampaign,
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

    // 7. Enqueue H-1 / H-2h reminders and send sync BOOKING ticket via Fonnte Free-safe delivery
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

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
        hasBookingTicket: true,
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
      sendWaNotification: true,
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
          session_format: resolvedFormat,
          price_idr: serviceDef.priceIdr,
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
