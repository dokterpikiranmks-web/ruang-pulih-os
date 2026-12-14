import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { checkAuthenticatedAdminSession } from '@/lib/auth/admin-guard';
import { isAppointmentNonVisited } from '@/lib/appointments/repeat-booking';

export const dynamic = 'force-dynamic';

const CleanupCategoryEnum = z.enum([
  'cancelled_noshow_appointments',
  'finished_wa_queue',
  'old_wa_bot_logs',
  'unconverted_leads',
  'old_ai_usage_logs',
]);

const CleanupActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('PURGE_CATEGORIES'),
    categories: z.array(CleanupCategoryEnum).min(1, 'Pilih minimal 1 kategori database untuk dibersihkan'),
    older_than_days: z.number().int().min(0).max(3650).default(14),
  }),
  z.object({
    action: z.literal('DELETE_SINGLE_PATIENT'),
    patient_id: z.string().uuid('ID pasien tidak valid'),
    confirm_text: z.string().trim(),
  }),
]);

function computeCutoffIso(olderThanDays: number): string | null {
  if (olderThanDays <= 0) return null;
  return new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();
}

export async function GET(request: Request) {
  try {
    const auth = await checkAuthenticatedAdminSession();
    if (!auth.authenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const url = new URL(request.url);
    const olderThanDaysRaw = Number(url.searchParams.get('older_than_days') ?? '14');
    const olderThanDays = Number.isFinite(olderThanDaysRaw)
      ? Math.max(0, Math.min(3650, Math.floor(olderThanDaysRaw)))
      : 14;
    const cutoffIso = computeCutoffIso(olderThanDays);

    const admin = createAdminClient();

    // 1. Appointments that are CANCELLED, [DIBATALKAN], or NO_SHOW
    let apptQuery = admin
      .from('appointments')
      .select('id, patient_id, lead_id, status, notes, slot_start, created_at')
      .order('slot_start', { ascending: false })
      .limit(1000);
    if (cutoffIso) {
      apptQuery = apptQuery.lt('slot_start', cutoffIso);
    }

    // 2. WA Queue (SENT / CANCELLED / FAILED)
    let waQQuery = admin
      .from('wa_queue')
      .select('id', { count: 'exact', head: true })
      .in('status', ['SENT', 'CANCELLED', 'FAILED']);
    if (cutoffIso) {
      waQQuery = waQQuery.lt('created_at', cutoffIso);
    }

    // 3. WA Bot Messages
    let botMsgQuery = admin
      .from('wa_bot_messages')
      .select('id', { count: 'exact', head: true });
    if (cutoffIso) {
      botMsgQuery = botMsgQuery.lt('created_at', cutoffIso);
    }

    // 4. Leads Triage + linked lead IDs
    let leadsQuery = admin
      .from('leads_triage')
      .select('id, created_at')
      .limit(1000);
    if (cutoffIso) {
      leadsQuery = leadsQuery.lt('created_at', cutoffIso);
    }

    // 5. AI Usage Logs
    let aiLogsQuery = admin
      .from('ai_usage_logs')
      .select('id', { count: 'exact', head: true });
    if (cutoffIso) {
      aiLogsQuery = aiLogsQuery.lt('created_at', cutoffIso);
    }

    // 6. All Patients + all appointments summary (to preview safe test-patient deletion)
    const [
      allApptsPreviewRes,
      waQRes,
      botMsgRes,
      leadsRes,
      allLinkedApptLeadsRes,
      aiLogsRes,
      patientsRes,
      allApptsStatsRes,
    ] = await Promise.all([
      apptQuery,
      waQQuery,
      botMsgQuery,
      leadsQuery,
      admin.from('appointments').select('lead_id').not('lead_id', 'is', null),
      aiLogsQuery,
      admin
        .from('patients')
        .select('id, full_name, whatsapp, created_at')
        .order('created_at', { ascending: false })
        .limit(200),
      admin
        .from('appointments')
        .select('id, patient_id, status, notes')
        .limit(1500),
    ]);

    const nonVisitedAppts = (allApptsPreviewRes.data || []).filter((a) =>
      isAppointmentNonVisited(a)
    );

    const linkedLeadIds = new Set(
      (allLinkedApptLeadsRes.data || [])
        .map((r) => r.lead_id)
        .filter((id): id is string => Boolean(id))
    );
    const unconvertedLeadsCount = (leadsRes.data || []).filter(
      (l) => !linkedLeadIds.has(l.id)
    ).length;

    const statsByPatient = new Map<
      string,
      { total: number; attendedOrActive: number; nonVisited: number }
    >();
    for (const a of allApptsStatsRes.data || []) {
      if (!a.patient_id) continue;
      const cur = statsByPatient.get(a.patient_id) || {
        total: 0,
        attendedOrActive: 0,
        nonVisited: 0,
      };
      cur.total++;
      if (isAppointmentNonVisited(a)) {
        cur.nonVisited++;
      } else {
        cur.attendedOrActive++;
      }
      statsByPatient.set(a.patient_id, cur);
    }

    const patientsSummary = (patientsRes.data || []).map((p) => {
      const st = statsByPatient.get(p.id) || {
        total: 0,
        attendedOrActive: 0,
        nonVisited: 0,
      };
      return {
        id: p.id,
        full_name: p.full_name,
        whatsapp: p.whatsapp,
        created_at: p.created_at,
        attended_count: st.attendedOrActive,
        non_visited_count: st.nonVisited,
      };
    });

    return NextResponse.json({
      success: true,
      older_than_days: olderThanDays,
      counts: {
        cancelled_noshow_appointments: nonVisitedAppts.length,
        finished_wa_queue: waQRes.count ?? 0,
        old_wa_bot_logs: botMsgRes.count ?? 0,
        unconverted_leads: unconvertedLeadsCount,
        old_ai_usage_logs: aiLogsRes.count ?? 0,
      },
      patients_summary: patientsSummary,
    });
  } catch (err) {
    console.error('[Database Cleanup GET] Error:', err);
    return NextResponse.json(
      { error: 'Gagal memuat ringkasan pembersihan database.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await checkAuthenticatedAdminSession();
    if (!auth.authenticated) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json();
    const payload = CleanupActionSchema.parse(json);
    const admin = createAdminClient();

    if (payload.action === 'DELETE_SINGLE_PATIENT') {
      if (payload.confirm_text.toUpperCase() !== 'HAPUS') {
        return NextResponse.json(
          { error: 'Ketik kata HAPUS untuk mengonfirmasi penghapusan satu data pasien.' },
          { status: 400 }
        );
      }

      const pid = payload.patient_id;
      const { data: targetPatient } = await admin
        .from('patients')
        .select('id, full_name')
        .eq('id', pid)
        .maybeSingle();

      if (!targetPatient) {
        return NextResponse.json(
          { error: 'Data pasien tidak ditemukan.' },
          { status: 404 }
        );
      }

      // 1. Delete V3 dual-clinic child records cleanly if tables exist
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: tsPts } = await (admin as any)
          .from('ts_patients')
          .select('id')
          .eq('legacy_patient_id', pid);
        const tsIds = (tsPts || []).map((r: { id: string }) => r.id);
        if (tsIds.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (admin as any).from('ts_encounters').delete().in('ts_patient_id', tsIds);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (admin as any).from('ts_patients').delete().in('id', tsIds);
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: hpPts } = await (admin as any)
          .from('hp_patients')
          .select('id')
          .eq('legacy_patient_id', pid);
        const hpIds = (hpPts || []).map((r: { id: string }) => r.id);
        if (hpIds.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (admin as any).from('hp_encounters').delete().in('hp_patient_id', hpIds);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (admin as any).from('hp_patients').delete().in('id', hpIds);
        }
      } catch {
        // Ignore if 008 tables don't exist
      }

      // 2. Delete legacy dependent records safely in FK order
      await admin.from('patient_reviews').delete().eq('patient_id', pid);
      await admin.from('progress_logs').delete().eq('patient_id', pid);
      await admin.from('wa_queue').delete().eq('patient_id', pid);
      await admin.from('clinical_protocols').delete().eq('patient_id', pid);
      await admin.from('patient_intakes').delete().eq('patient_id', pid);
      await admin.from('appointments').delete().eq('patient_id', pid);

      const { error: delPatErr } = await admin.from('patients').delete().eq('id', pid);
      if (delPatErr) {
        return NextResponse.json(
          { error: `Gagal menghapus pasien: ${delPatErr.message}` },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        action: 'DELETE_SINGLE_PATIENT',
        deleted_patient_name: targetPatient.full_name,
      });
    }

    // PURGE_CATEGORIES
    const cutoffIso = computeCutoffIso(payload.older_than_days);
    const deleted: Record<string, number> = {};

    for (const cat of payload.categories) {
      if (cat === 'cancelled_noshow_appointments') {
        let q = admin
          .from('appointments')
          .select('id, status, notes, slot_start')
          .limit(1000);
        if (cutoffIso) q = q.lt('slot_start', cutoffIso);
        const { data: rows } = await q;
        const targetIds = (rows || [])
          .filter((r) => isAppointmentNonVisited(r))
          .map((r) => r.id);

        if (targetIds.length > 0) {
          // Nullify encounter references or clear dependent wa_queue first
          await admin.from('wa_queue').delete().in('appointment_id', targetIds);
          await admin.from('patient_reviews').delete().in('appointment_id', targetIds);
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (admin as any)
              .from('ts_encounters')
              .update({ appointment_id: null })
              .in('appointment_id', targetIds);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (admin as any)
              .from('hp_encounters')
              .update({ appointment_id: null })
              .in('appointment_id', targetIds);
          } catch {
            // Ignore if V3 tables don't exist
          }
          const { error: delErr } = await admin
            .from('appointments')
            .delete()
            .in('id', targetIds);
          if (!delErr) {
            deleted[cat] = targetIds.length;
          }
        } else {
          deleted[cat] = 0;
        }
      } else if (cat === 'finished_wa_queue') {
        let q = admin
          .from('wa_queue')
          .delete({ count: 'exact' })
          .in('status', ['SENT', 'CANCELLED', 'FAILED']);
        if (cutoffIso) q = q.lt('created_at', cutoffIso);
        const { count } = await q;
        deleted[cat] = count ?? 0;
      } else if (cat === 'old_wa_bot_logs') {
        let qMsg = admin.from('wa_bot_messages').delete({ count: 'exact' });
        if (cutoffIso) {
          qMsg = qMsg.lt('created_at', cutoffIso);
        } else {
          qMsg = qMsg.gte('created_at', '1970-01-01T00:00:00Z');
        }
        const { count } = await qMsg;

        let qSess = admin
          .from('wa_bot_sessions')
          .delete()
          .neq('status', 'HUMAN_HANDOVER');
        if (cutoffIso) {
          qSess = qSess.lt('last_interaction_at', cutoffIso);
        }
        await qSess;
        deleted[cat] = count ?? 0;
      } else if (cat === 'unconverted_leads') {
        let qLeads = admin.from('leads_triage').select('id').limit(1000);
        if (cutoffIso) qLeads = qLeads.lt('created_at', cutoffIso);
        const [{ data: candidateLeads }, { data: linkedAppts }] = await Promise.all([
          qLeads,
          admin.from('appointments').select('lead_id').not('lead_id', 'is', null),
        ]);
        const linkedSet = new Set(
          (linkedAppts || []).map((a) => a.lead_id).filter((id): id is string => Boolean(id))
        );
        const delIds = (candidateLeads || [])
          .map((l) => l.id)
          .filter((id) => !linkedSet.has(id));

        if (delIds.length > 0) {
          const { error: delLeadErr } = await admin
            .from('leads_triage')
            .delete()
            .in('id', delIds);
          deleted[cat] = delLeadErr ? 0 : delIds.length;
        } else {
          deleted[cat] = 0;
        }
      } else if (cat === 'old_ai_usage_logs') {
        let qAi = admin.from('ai_usage_logs').delete({ count: 'exact' });
        if (cutoffIso) {
          qAi = qAi.lt('created_at', cutoffIso);
        } else {
          qAi = qAi.gte('created_at', '1970-01-01T00:00:00Z');
        }
        const { count } = await qAi;
        deleted[cat] = count ?? 0;
      }
    }

    return NextResponse.json({
      success: true,
      action: 'PURGE_CATEGORIES',
      older_than_days: payload.older_than_days,
      deleted,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Validasi permintaan pembersihan gagal.' },
        { status: 400 }
      );
    }
    console.error('[Database Cleanup POST] Error:', err);
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat membersihkan database.' },
      { status: 500 }
    );
  }
}
