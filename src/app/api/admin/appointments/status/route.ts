import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';

export const dynamic = 'force-dynamic';

const UpdateStatusSchema = z.object({
  appointment_id: z.string().uuid('ID Reservasi tidak valid'),
  status: z.enum(['BOOKED', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'RESCHEDULED', 'CANCELLED']),
  amount_paid_idr: z.number().int().min(0).optional().default(0),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = UpdateStatusSchema.parse(json);

    const admin = createAdminClient();

    // 1. Fetch current appointment & patient info
    const { data: appt, error: fetchErr } = await admin
      .from('appointments')
      .select('id, patient_id, package_type, notes, slot_start, patients(id, full_name, whatsapp, magic_token)')
      .eq('id', payload.appointment_id)
      .single();

    if (fetchErr || !appt) {
      return NextResponse.json({ error: 'Reservasi tidak ditemukan.' }, { status: 404 });
    }

    const patient = appt.patients as unknown as {
      id: string;
      full_name: string;
      whatsapp: string;
      magic_token: string;
    };

    // 2. Update status and payment
    const updateData: {
      status: 'BOOKED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'RESCHEDULED' | 'CANCELLED';
      amount_paid_idr?: number;
    } = {
      status: payload.status,
    };

    if (payload.status === 'COMPLETED' && payload.amount_paid_idr > 0) {
      updateData.amount_paid_idr = payload.amount_paid_idr;
    }

    let { error: updateErr } = await admin
      .from('appointments')
      .update(updateData)
      .eq('id', payload.appointment_id);

    if (
      updateErr &&
      updateData.status === 'CANCELLED' &&
      (updateErr.code === '23514' || updateErr.message?.includes('appointments_status_check'))
    ) {
      const retryRes = await admin
        .from('appointments')
        .update({ ...updateData, status: 'RESCHEDULED' })
        .eq('id', payload.appointment_id);
      updateErr = retryRes.error;
    }

    if (updateErr) {
      console.error('[Admin Status API] Update error:', updateErr);
      return NextResponse.json(
        { error: 'Gagal memperbarui status reservasi.', details: updateErr.message },
        { status: 500 }
      );
    }

    const nowMs = Date.now();

    // 3. Logic when status becomes COMPLETED -> Enqueue POST_REVIEW (+2h), H_PLUS_3 (+3 days), and WEEKLY_CHECKIN (H+7)
    if (payload.status === 'COMPLETED') {
      const postReviewTime = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString();

      // H+3 days at 10:00 WITA
      const hPlus3Date = new Date(nowMs + 3 * 24 * 60 * 60 * 1000);
      const hPlus3Parts = getWITAParts(hPlus3Date);
      const hPlus3Iso = createWITAISOString(
        hPlus3Parts.year,
        hPlus3Parts.month,
        hPlus3Parts.day,
        10,
        0,
        0
      );

      // H+7 days at 09:30 WITA
      const hPlus7Date = new Date(nowMs + 7 * 24 * 60 * 60 * 1000);
      const hPlus7Parts = getWITAParts(hPlus7Date);
      const hPlus7Iso = createWITAISOString(
        hPlus7Parts.year,
        hPlus7Parts.month,
        hPlus7Parts.day,
        9,
        30,
        0
      );

      const pinLast4 = patient.whatsapp ? patient.whatsapp.slice(-4) : '';
      const reviewUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://ruangpulihmakassar.com'}/review/${payload.appointment_id}`;
      const patientPwaUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://ruangpulihmakassar.com'}/p/${patient.magic_token}`;
      const serviceMeta = parseAppointmentServiceMeta({
        package_type: appt.package_type,
        notes: appt.notes,
        slot_start: appt.slot_start,
      });
      const sessionNoun =
        serviceMeta.category === 'HIPNOTERAPI'
          ? 'sesi Konseling & Hipnoterapi Klinis'
          : 'sesi terapi totok saraf';

      const postReviewBody = `Terima kasih atas kunjungan sesi Anda hari ini di *Ruang Pulih Makassar*, Bapak/Ibu *${patient.full_name}*.

Bagaimana perasaan Anda pasca ${sessionNoun} tadi? Kami sangat menghargai masukan Anda untuk peningkatan pelayanan kami:
⭐ Berikan Ulasan Anda: ${reviewUrl}

Pantau terus catatan protokol mandiri dan progres pemulihan Anda di Aplikasi Pasien Ruang Pulih:
📱 Akses Aplikasi: ${patientPwaUrl}`;

      const hPlus3Body = `Halo Bapak/Ibu *${patient.full_name}*, ini adalah pesan pemantauan (follow-up) H+3 dari Ruang Pulih Makassar.

Bagaimana perkembangan keluhan dan rasa nyaman di tubuh Anda setelah beberapa hari istirahat dan menjalankan panduan di rumah?
Jika Anda ingin menjadwalkan sesi terapi lanjutan untuk melanjutkan penguraian akar masalah, silakan hubungi kami atau buka kartu sesi di aplikasi pasien Anda:
📱 ${patientPwaUrl}`;

      const weeklyCheckInBody = `Halo Bapak/Ibu *${patient.full_name}*, sudah 1 minggu berlalu sejak sesi terapi Anda di *Ruang Pulih Makassar*.

Bagaimana kabar tubuh dan pergerakan Anda hari ini? Mohon luangkan waktu 30 detik untuk mengisi check-in progres mingguan Anda di aplikasi pasien:
📱 ${patientPwaUrl}
*(Gunakan 4 digit terakhir nomor WhatsApp Anda: **${pinLast4}** sebagai PIN masuk)*

Semoga proses pemulihan Anda terus berjalan lancar dan semakin nyaman!`;

      await admin.from('wa_queue').insert([
        {
          appointment_id: payload.appointment_id,
          patient_id: patient.id,
          trigger_type: 'POST_REVIEW',
          scheduled_for: postReviewTime,
          message_body: postReviewBody,
          status: 'PENDING',
          retry_count: 0,
        },
        {
          appointment_id: payload.appointment_id,
          patient_id: patient.id,
          trigger_type: 'H_PLUS_3',
          scheduled_for: hPlus3Iso,
          message_body: hPlus3Body,
          status: 'PENDING',
          retry_count: 0,
        },
        {
          appointment_id: payload.appointment_id,
          patient_id: patient.id,
          trigger_type: 'WEEKLY_CHECKIN',
          scheduled_for: hPlus7Iso,
          message_body: weeklyCheckInBody,
          status: 'PENDING',
          retry_count: 0,
        },
      ]);

      // Cancel any remaining pre-visit reminders (H_MINUS_1, H_MINUS_2H) so they can never be sent after completion
      await admin
        .from('wa_queue')
        .update({
          status: 'CANCELLED',
          last_error: 'Appointment telah COMPLETED. Reminder pra-kunjungan dibatalkan.',
        })
        .eq('appointment_id', payload.appointment_id)
        .in('trigger_type', ['H_MINUS_1', 'H_MINUS_2H'])
        .eq('status', 'PENDING');
    }

    // 4. Logic when status becomes NO_SHOW or CANCELLED -> Cancel all pending WA messages for this appointment
    if (payload.status === 'NO_SHOW' || payload.status === 'CANCELLED') {
      await admin
        .from('wa_queue')
        .update({
          status: 'CANCELLED',
          last_error: `Appointment berstatus ${payload.status}. Seluruh antrean WA dibatalkan.`,
        })
        .eq('appointment_id', payload.appointment_id)
        .eq('status', 'PENDING');
    }

    return NextResponse.json({
      success: true,
      appointment_id: payload.appointment_id,
      status: payload.status,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validasi form gagal', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Status API] Unexpected error:', err);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
