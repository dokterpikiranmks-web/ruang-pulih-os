import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  getDomainEncounterTable,
  getDomainPatientTable,
  isDualClinicTableMissingError,
} from '@/lib/clinic/dual-clinic';
import { parseAppointmentServiceMeta } from '@/lib/utils/service-meta';
import { parseSessionPackageTag } from '@/lib/appointments/repeat-booking';
import { buildPostSessionWaSummary } from '@/lib/clinic/portal-v3';
import { buildPostReviewQueueInsert } from '@/lib/wa/reminders';
import { createWITAISOString, getWITAParts } from '@/lib/utils/timezone';
import { buildManualWaUrl, sendWhatsAppViaFonnte } from '@/lib/wa/fonnte';

export const dynamic = 'force-dynamic';

const SignEncounterSchema = z.object({
  domain: z.enum(['totok_saraf', 'hipnoterapi']),
  // Totok Saraf post-session fields
  post_session_vas: z.number().int().min(0).max(10).optional().nullable(),
  practitioner_execution_notes: z.string().max(4000).optional().nullable(),
  // Hipnoterapi post-session fields
  suds_post: z.number().int().min(0).max(10).optional().nullable(),
  anchor_cue_established: z.string().max(400).optional().nullable(),
  session_response_notes: z.string().max(4000).optional().nullable(),
  // Autopilot closing options
  amount_paid_idr: z.number().int().min(0).max(50_000_000).optional().nullable(),
  mark_appointment_completed: z.boolean().optional().default(true),
  publish_to_portal: z.boolean().optional().default(true),
  send_wa_summary: z.boolean().optional().default(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ encounterId: string }> }
) {
  try {
    const { encounterId } = await context.params;
    const json = await request.json();
    const payload = SignEncounterSchema.parse(json);

    const admin = createAdminClient();
    const encounterTable = getDomainEncounterTable(payload.domain);
    const patientTable = getDomainPatientTable(payload.domain);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing, error: fetchErr } = await (admin as any)
      .from(encounterTable)
      .select('*')
      .eq('id', encounterId)
      .maybeSingle();

    if (fetchErr) {
      if (isDualClinicTableMissingError(fetchErr)) {
        return NextResponse.json(
          {
            success: false,
            migration_required: true,
            error: 'Jalankan migrasi SQL 008_dual_clinic_v3.sql di Supabase SQL Editor terlebih dahulu.',
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: 'Gagal memuat catatan kunjungan.', details: fetchErr.message },
        { status: 500 }
      );
    }

    if (!existing) {
      return NextResponse.json(
        { error: 'Catatan kunjungan tidak ditemukan.' },
        { status: 404 }
      );
    }

    if (existing.status === 'SIGNED_LOCKED') {
      return NextResponse.json(
        {
          error: 'Catatan kunjungan ini sudah dikunci (SIGNED_LOCKED).',
          code: 'ENCOUNTER_ALREADY_SIGNED',
        },
        { status: 409 }
      );
    }

    const signedAt = new Date().toISOString();
    const baseSignPatch =
      payload.domain === 'totok_saraf'
        ? {
            post_session_vas: payload.post_session_vas ?? existing.post_session_vas ?? null,
            practitioner_execution_notes:
              payload.practitioner_execution_notes?.trim() ??
              existing.practitioner_execution_notes ??
              null,
            status: 'SIGNED_LOCKED',
            signed_at: signedAt,
          }
        : {
            suds_post: payload.suds_post ?? existing.suds_post ?? null,
            anchor_cue_established:
              payload.anchor_cue_established?.trim() ??
              existing.anchor_cue_established ??
              null,
            session_response_notes:
              payload.session_response_notes?.trim() ??
              existing.session_response_notes ??
              null,
            status: 'SIGNED_LOCKED',
            signed_at: signedAt,
          };

    const signPatchWithPortal = payload.publish_to_portal
      ? { ...baseSignPatch, published_to_portal_at: signedAt }
      : baseSignPatch;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let { data: signed, error: signErr } = await (admin as any)
      .from(encounterTable)
      .update(signPatchWithPortal)
      .eq('id', encounterId)
      .select('*')
      .single();

    // Graceful fallback if SQL 009 (published_to_portal_at column) hasn't been executed yet
    if (
      signErr &&
      (signErr.code === '42703' || signErr.message?.includes('published_to_portal_at'))
    ) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const retryRes = await (admin as any)
        .from(encounterTable)
        .update(baseSignPatch)
        .eq('id', encounterId)
        .select('*')
        .single();
      signed = retryRes.data;
      signErr = retryRes.error;
    }

    if (signErr) {
      return NextResponse.json(
        { error: 'Gagal mengunci catatan kunjungan.', details: signErr.message },
        { status: 500 }
      );
    }

    // Fetch domain patient & linked legacy patient to sync appointment + WA autopilot
    const domainPatientId =
      payload.domain === 'hipnoterapi' ? existing.hp_patient_id : existing.ts_patient_id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: domainPatient } = await (admin as any)
      .from(patientTable)
      .select('id, legacy_patient_id, full_name, wa_number')
      .eq('id', domainPatientId)
      .maybeSingle();

    const legacyPatientId: string | null = domainPatient?.legacy_patient_id || null;
    let legacyPatient: { id: string; full_name: string; whatsapp: string; magic_token: string } | null = null;
    if (legacyPatientId) {
      const { data: lp } = await admin
        .from('patients')
        .select('id, full_name, whatsapp, magic_token')
        .eq('id', legacyPatientId)
        .maybeSingle();
      legacyPatient = lp;
    }

    // Autopilot 1: Mark linked appointment COMPLETED + record kas masuk + enqueue post-session reminders
    let appointmentCompleted = false;
    let recordedAmountIdr: number | null = null;
    let completedAppointmentId: string | null = null;

    if (payload.mark_appointment_completed && (existing.appointment_id || legacyPatientId)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let targetAppt: any = null;
      if (existing.appointment_id) {
        const { data: exactAppt } = await admin
          .from('appointments')
          .select('id, patient_id, slot_start, package_type, status, amount_paid_idr, notes')
          .eq('id', existing.appointment_id)
          .maybeSingle();
        targetAppt = exactAppt;
      } else if (legacyPatientId) {
        const { data: candidates } = await admin
          .from('appointments')
          .select('id, patient_id, slot_start, package_type, status, amount_paid_idr, notes')
          .eq('patient_id', legacyPatientId)
          .in('status', ['BOOKED', 'CONFIRMED'])
          .order('slot_start', { ascending: false })
          .limit(5);
        targetAppt = (candidates || [])[0] || null;
      }

      if (
        targetAppt &&
        targetAppt.status !== 'CANCELLED' &&
        targetAppt.status !== 'NO_SHOW'
      ) {
        const serviceMeta = parseAppointmentServiceMeta({
          package_type: targetAppt.package_type,
          notes: targetAppt.notes,
          slot_start: targetAppt.slot_start,
        });
        const pkgTag = parseSessionPackageTag(targetAppt.notes);
        const defaultFee = pkgTag.isPackageSession ? 0 : serviceMeta.priceIdr;
        const resolvedAmount =
          typeof payload.amount_paid_idr === 'number'
            ? payload.amount_paid_idr
            : targetAppt.amount_paid_idr > 0
            ? targetAppt.amount_paid_idr
            : defaultFee;

        const { error: apptUpdErr } = await admin
          .from('appointments')
          .update({
            status: 'COMPLETED',
            amount_paid_idr: resolvedAmount,
          })
          .eq('id', targetAppt.id);

        if (!apptUpdErr) {
          appointmentCompleted = true;
          recordedAmountIdr = resolvedAmount;
          completedAppointmentId = targetAppt.id;

          // Cancel pending pre-visit reminders
          await admin
            .from('wa_queue')
            .update({
              status: 'CANCELLED',
              last_error: 'Sesi selesai via V3 Autopilot Closing.',
            })
            .eq('appointment_id', targetAppt.id)
            .in('trigger_type', ['H_MINUS_1', 'H_MINUS_2H'])
            .eq('status', 'PENDING');

          // Enqueue POST_REVIEW, H_PLUS_3, WEEKLY_CHECKIN only if not already queued
          const { data: existingPostRows } = await admin
            .from('wa_queue')
            .select('trigger_type')
            .eq('appointment_id', targetAppt.id)
            .in('trigger_type', ['POST_REVIEW', 'H_PLUS_3', 'WEEKLY_CHECKIN']);

          const alreadyQueued = new Set(
            (existingPostRows || []).map((r: { trigger_type: string }) => r.trigger_type)
          );

          const patientFullName =
            legacyPatient?.full_name || domainPatient?.full_name || 'Bapak/Ibu';
          const completedAtMs = Date.now();
          const hPlus3Parts = getWITAParts(new Date(completedAtMs + 3 * 24 * 60 * 60 * 1000));
          const hPlus7Parts = getWITAParts(new Date(completedAtMs + 7 * 24 * 60 * 60 * 1000));

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const postQueueInserts: any[] = [];

          if (!alreadyQueued.has('POST_REVIEW')) {
            postQueueInserts.push(
              buildPostReviewQueueInsert({
                appointmentId: targetAppt.id,
                patientId: targetAppt.patient_id,
                fullName: patientFullName,
                packageType: targetAppt.package_type,
                notes: targetAppt.notes,
                slotStart: targetAppt.slot_start,
                nowMs: completedAtMs,
              })
            );
          }

          if (!alreadyQueued.has('H_PLUS_3')) {
            postQueueInserts.push({
              appointment_id: targetAppt.id,
              patient_id: targetAppt.patient_id,
              trigger_type: 'H_PLUS_3',
              scheduled_for: createWITAISOString(
                hPlus3Parts.year,
                hPlus3Parts.month,
                hPlus3Parts.day,
                9,
                30,
                0
              ),
              message_body: `Halo Bapak/Ibu *${patientFullName}*, ini adalah pesan pemantauan (follow-up) H+3 dari Ruang Pulih Makassar.\n\nBagaimana perkembangan keluhan dan rasa nyaman di tubuh Anda setelah beberapa hari istirahat dan menjalankan panduan pemulihan di rumah?\nJika ingin berkonsultasi lanjutan atau menjadwalkan sesi berikutnya, silakan balas langsung pesan WhatsApp ini ya. Semoga tubuh semakin nyaman dan bertenaga.`,
              status: 'PENDING',
              retry_count: 0,
            });
          }

          if (!alreadyQueued.has('WEEKLY_CHECKIN')) {
            postQueueInserts.push({
              appointment_id: targetAppt.id,
              patient_id: targetAppt.patient_id,
              trigger_type: 'WEEKLY_CHECKIN',
              scheduled_for: createWITAISOString(
                hPlus7Parts.year,
                hPlus7Parts.month,
                hPlus7Parts.day,
                9,
                30,
                0
              ),
              message_body: `Halo Bapak/Ibu *${patientFullName}*, sudah 1 minggu berlalu sejak sesi terapi Anda di *Ruang Pulih Makassar*.\n\nBagaimana kabar tubuh, tidur, dan pergerakan Anda hari ini? Boleh balas singkat pesan ini dengan angka keluhan Anda saat ini (0 = sangat nyaman, 10 = masih terasa berat) agar praktisi kami dapat memantau progres pemulihan Anda.\n\nSemoga proses pemulihan Anda terus berjalan lancar dan semakin nyaman!`,
              status: 'PENDING',
              retry_count: 0,
            });
          }

          if (postQueueInserts.length > 0) {
            await admin.from('wa_queue').insert(postQueueInserts);
          }
        }
      }
    }

    // Autopilot 2: Build & send Fonnte-Free post-session WA home-care summary
    const targetWa = legacyPatient?.whatsapp || domainPatient?.wa_number || '';
    const summaryResult = buildPostSessionWaSummary({
      domain: payload.domain,
      fullName: legacyPatient?.full_name || domainPatient?.full_name || 'Bapak/Ibu',
      visitNumber: Number(signed.visit_number || existing.visit_number || 1),
      encounter: signed,
    });

    let waSummarySent = false;
    let waSummaryError: string | null = null;
    const manualWaFallbackUrl = targetWa
      ? buildManualWaUrl(targetWa, summaryResult.message)
      : null;

    if (payload.send_wa_summary && targetWa) {
      if (process.env.FONNTE_TOKEN) {
        try {
          const sendRes = await sendWhatsAppViaFonnte({
            target: targetWa,
            message: summaryResult.message,
            timeoutMs: 6000,
          });
          waSummarySent = sendRes.success;
          if (!sendRes.success) {
            waSummaryError = sendRes.error || 'Gagal mengirim ringkasan WA via Fonnte.';
          }
        } catch (fErr) {
          waSummaryError = fErr instanceof Error ? fErr.message : 'Exception kirim Fonnte WA.';
        }
      } else {
        waSummaryError = 'FONNTE_TOKEN belum dikonfigurasi.';
      }
    }

    return NextResponse.json({
      success: true,
      domain: payload.domain,
      encounter: signed,
      signed_by: 'Ahmad Jawahir Zain, CHt',
      autopilot: {
        appointment_completed: appointmentCompleted,
        completed_appointment_id: completedAppointmentId,
        amount_paid_idr: recordedAmountIdr,
        published_to_portal: Boolean(payload.publish_to_portal),
        wa_summary_sent: waSummarySent,
        wa_summary_error: waSummaryError,
        wa_summary_text: summaryResult.message,
        manual_wa_fallback_url: manualWaFallbackUrl,
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi penutupan sesi gagal.', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Admin Clinic Encounter Sign API] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat mengunci catatan sesi.' },
      { status: 500 }
    );
  }
}
