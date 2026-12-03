import { NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
import { sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';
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
import {
  buildPreVisitReminderInserts,
  type WAQueueInsertRow,
} from '@/lib/wa/reminders';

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

    // 1. Normalize Indonesian Phone Number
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
    const formattedDateTime = formatWITADateTime(slotStartDate);

    // 5. Auto-enqueue H_MINUS_1 & H_MINUS_2H reminders; optionally enqueue & instant-send BOOKING ticket
    let waQueued = false;
    let waSentInstant = false;

    const intakeUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://ruangpulihmakassar.com'}/intake/${magicToken}`;
    const gmapsUrl =
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_LOCATION_URL ||
      process.env.NEXT_PUBLIC_GMAPS_REVIEW_URL ||
      'https://maps.google.com/?q=Ruang+Pulih+Makassar';

    const waQueueInserts: WAQueueInsertRow[] = [];
    let bookingMessageBody = '';

    if (payload.send_wa_notification) {
      if (serviceDef.category === 'HIPNOTERAPI') {
        bookingMessageBody = `Halo *${payload.full_name}*, jadwal sesi *Konseling & Hipnoterapi Klinis* Anda di *Ruang Pulih Makassar* telah terkonfirmasi oleh praktisi:

📅 *Jadwal Sesi:* ${formattedDateTime}
📍 *Format:* ${sessionFormat === 'ONLINE' ? 'Online via Video Call' : `Offline di Klinik — Jl. Batua Raya 10B No. 9, Makassar (${gmapsUrl})`}
🏷️ *Pilihan Layanan:* ${serviceDef.label} (Rp ${serviceDef.priceIdr.toLocaleString('id-ID')})

💡 *Catatan Sebelum Sesi:*
- Hipnoterapi Klinis dilakukan dalam kondisi *100% sadar penuh, nyaman, dan terkendali*.
- Hindari konsumsi kafein berlebih 2 jam sebelum sesi.
${sessionFormat === 'ONLINE' ? '- Siapkan ruangan tenang, privat, dan koneksi internet stabil.' : '- Mohon hadir 10 menit lebih awal.'}

📝 *Kuesioner Awal (Opsional tapi Dianjurkan):*
🔗 ${intakeUrl}
*(PIN masuk: **${pinLast4}**)*

Sampai jumpa di sesi Anda!`;
      } else {
        bookingMessageBody = `Halo *${payload.full_name}*, jadwal terapi Anda di *Ruang Pulih Makassar* telah terkonfirmasi oleh praktisi:

📅 *Jadwal Terapi:* ${formattedDateTime}
📍 *Alamat Klinik:* Jl. Batua Raya 10B No. 9, Makassar
🗺️ *Google Maps:* ${gmapsUrl}
🏷️ *Pilihan Paket:* ${serviceDef.key === 'SINGLE_150K' ? 'Sesi Awal 60 Menit (Rp 150.000)' : 'Paket Pemulihan 3 Sesi (Rp 400.000)'}

💡 *Tips Persiapan:*
- Kenakan pakaian longgar/nyaman (kaos & celana training).
- Hindari makan berat 1 jam sebelum sesi terapi.
- Mohon hadir 10 menit lebih awal.

📝 *Pra-Pemeriksaan Awal (Opsional tapi Sangat Dianjurkan):*
Agar terapis kami dapat mempelajari perkembangan kondisi Anda sebelum tiba, silakan isi formulir singkat & foto obat/hasil lab Anda di sini:
🔗 ${intakeUrl}
*(Gunakan 4 digit terakhir nomor WhatsApp Anda: **${pinLast4}** sebagai PIN masuk)*

Sampai jumpa di Ruang Pulih Makassar!`;
      }

      waQueueInserts.push({
        appointment_id: appointmentId,
        patient_id: patientId,
        trigger_type: 'BOOKING',
        scheduled_for: new Date(nowMs).toISOString(),
        message_body: bookingMessageBody,
        status: 'PENDING',
        retry_count: 0,
      });
    }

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
    waQueueInserts.push(...preVisitReminders);

    if (waQueueInserts.length > 0) {
      const { data: insertedQueue, error: waQueueError } = await admin
        .from('wa_queue')
        .insert(waQueueInserts)
        .select('id, trigger_type');

      if (!waQueueError) {
        waQueued = true;

        const bookingQueueItem = (insertedQueue || []).find((q) => q.trigger_type === 'BOOKING');
        if (payload.send_wa_notification && bookingQueueItem && process.env.FONNTE_TOKEN) {
          try {
            const fonnteRes = await sendWhatsAppViaFonnte({
              target: normalizedPhone,
              message: bookingMessageBody,
              timeoutMs: 4000,
            });
            if (fonnteRes.success) {
              waSentInstant = true;
              await admin
                .from('wa_queue')
                .update({ status: 'SENT', sent_at: new Date().toISOString() })
                .eq('id', bookingQueueItem.id);
            }
          } catch (fonnteErr) {
            console.warn('[Admin Manual Book] Instant Fonnte send caught:', fonnteErr);
          }
        }
      }
    }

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
        wa_queued: waQueued,
        wa_sent_instant: waSentInstant,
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
