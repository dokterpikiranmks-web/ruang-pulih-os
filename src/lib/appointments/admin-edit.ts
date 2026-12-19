import { z } from 'zod';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';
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
import { hasActiveSlotCollision } from '@/lib/appointments/repeat-booking';

export const EditAppointmentSchema = z.object({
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
  session_format: z.enum(['OFFLINE', 'ONLINE', 'HOMECARE']).optional(),
  custom_price_idr: z.coerce.number().int().min(0).optional().nullable(),
  amount_paid_idr: z.number().int().min(0).optional(),
  notify_patient_wa: z.boolean().optional().default(false),
  patient_name: z.string().trim().min(2, 'Nama pasien minimal 2 karakter').optional(),
  patient_phone: z.string().trim().min(8, 'Nomor WhatsApp pasien tidak valid').optional(),
});

export type EditAppointmentInput = z.infer<typeof EditAppointmentSchema>;

export interface ApplyAppointmentPatchResult {
  ok: boolean;
  httpStatus: number;
  body: Record<string, unknown>;
}

/**
 * Validates normalized Indonesian WA number strictly to 10-14 digits (628...).
 */
export function validateNormalizedWaPhone(rawPhone: string): {
  valid: boolean;
  normalized: string;
  pin_last4: string;
  digitCount: number;
  error?: string;
} {
  const res = normalizeIndonesianPhone(rawPhone);
  const digitCount = res.normalized.length;
  if (!res.isValid || digitCount < 10 || digitCount > 14) {
    return {
      valid: false,
      normalized: res.normalized,
      pin_last4: res.pin_last4,
      digitCount,
      error: `Nomor WhatsApp tidak valid: harus diawali 08/628 dengan panjang 10–14 digit setelah normalisasi 628... (saat ini ${digitCount || 0} digit).`,
    };
  }
  return {
    valid: true,
    normalized: res.normalized,
    pin_last4: res.pin_last4,
    digitCount,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function applyAppointmentPatch(admin: any, appointmentId: string, payload: EditAppointmentInput): Promise<ApplyAppointmentPatchResult> {
  // 1. Fetch current appointment and patient
  const { data: currentAppt, error: fetchErr } = await admin
    .from('appointments')
    .select('id, patient_id, lead_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes, patients(id, full_name, whatsapp, magic_token, pin_last4)')
    .eq('id', appointmentId)
    .single();

  if (fetchErr || !currentAppt) {
    return {
      ok: false,
      httpStatus: 404,
      body: {
        error: 'Jadwal reservasi tidak ditemukan.',
        details: fetchErr?.message || null,
        code: 'NOT_FOUND',
      },
    };
  }

  const rawPatient = currentAppt.patients as unknown as {
    id: string;
    full_name: string;
    whatsapp: string;
    magic_token: string;
    pin_last4: string;
  } | null;

  if (!rawPatient) {
    return {
      ok: false,
      httpStatus: 404,
      body: { error: 'Data pasien untuk jadwal ini tidak ditemukan.', code: 'PATIENT_NOT_FOUND' },
    };
  }

  const originalPatient = { ...rawPatient };

  let effectivePatient = { ...originalPatient };
  let patientChanged = false;
  const nextName = payload.patient_name ? payload.patient_name.trim() : originalPatient.full_name;
  const nameChanged = Boolean(payload.patient_name && nextName !== originalPatient.full_name);

  // 2. Handle patient phone & name edits safely without unique constraint collisions
  let reassignedPatientId: string | undefined;
  if (payload.patient_phone !== undefined) {
    const phoneCheck = validateNormalizedWaPhone(payload.patient_phone);
    if (!phoneCheck.valid) {
      return {
        ok: false,
        httpStatus: 400,
        body: {
          error: phoneCheck.error || 'Nomor WhatsApp pasien tidak valid.',
          code: 'INVALID_PHONE_NUMBER',
        },
      };
    }

    const normalizedNewPhone = phoneCheck.normalized;
    const phoneChanged = normalizedNewPhone !== originalPatient.whatsapp;

    if (phoneChanged) {
      patientChanged = true;
      const { data: existingOwner } = await admin
        .from('patients')
        .select('id, full_name, whatsapp, magic_token, pin_last4')
        .eq('whatsapp', normalizedNewPhone)
        .maybeSingle();

      if (existingOwner && existingOwner.id !== originalPatient.id) {
        // Reassign appointment to existing owner of this WhatsApp number
        reassignedPatientId = existingOwner.id;
        if (payload.patient_name && nextName !== existingOwner.full_name) {
          const { error: updOtherErr } = await admin
            .from('patients')
            .update({ full_name: nextName })
            .eq('id', existingOwner.id);
          if (updOtherErr) {
            return {
              ok: false,
              httpStatus: 500,
              body: {
                error: 'Gagal memperbarui nama pasien tujuan.',
                details: updOtherErr.message,
              },
            };
          }
        }
        effectivePatient = {
          ...existingOwner,
          full_name: payload.patient_name ? nextName : existingOwner.full_name,
        };
      } else {
        // Update whatsapp & full_name on current patient record
        const { error: updPatErr } = await admin
          .from('patients')
          .update({
            whatsapp: normalizedNewPhone,
            pin_last4: phoneCheck.pin_last4,
            full_name: nextName,
          })
          .eq('id', originalPatient.id);

        if (updPatErr) {
          return {
            ok: false,
            httpStatus: 500,
            body: {
              error: 'Gagal memperbarui nomor WhatsApp pasien.',
              details: updPatErr.message,
            },
          };
        }

        effectivePatient = {
          ...originalPatient,
          full_name: nextName,
          whatsapp: normalizedNewPhone,
          pin_last4: phoneCheck.pin_last4,
        };
      }
    } else if (nameChanged) {
      patientChanged = true;
      const { error: updNameErr } = await admin
        .from('patients')
        .update({ full_name: nextName })
        .eq('id', originalPatient.id);

      if (updNameErr) {
        return {
          ok: false,
          httpStatus: 500,
          body: { error: 'Gagal memperbarui nama pasien.', details: updNameErr.message },
        };
      }
      effectivePatient.full_name = nextName;
    }
  } else if (nameChanged) {
    patientChanged = true;
    const { error: updNameErr } = await admin
      .from('patients')
      .update({ full_name: nextName })
      .eq('id', originalPatient.id);

    if (updNameErr) {
      return {
        ok: false,
        httpStatus: 500,
        body: { error: 'Gagal memperbarui nama pasien.', details: updNameErr.message },
      };
    }
    effectivePatient.full_name = nextName;
  }

  // 3. Service metadata & slot change evaluation (compare epoch ms, not raw ISO string!)
  const existingMeta = parseAppointmentServiceMeta({
    package_type: currentAppt.package_type,
    notes: currentAppt.notes,
    slot_start: currentAppt.slot_start,
  });

  const activeServiceKey: ServicePackageKey =
    (payload.package_type as ServicePackageKey | undefined) || existingMeta.serviceKey;
  const activeFormat: SessionFormat = payload.session_format || existingMeta.format;
  const activeServiceDef = SERVICE_PACKAGE_CATALOG[activeServiceKey];
  const effectiveCustomPriceIdr: number | null =
    activeFormat === 'HOMECARE'
      ? typeof payload.custom_price_idr === 'number' && Number.isFinite(payload.custom_price_idr)
        ? Math.round(payload.custom_price_idr)
        : existingMeta.format === 'HOMECARE'
        ? existingMeta.priceIdr
        : activeServiceDef.priceIdr
      : null;
  const effectiveServicePriceIdr =
    effectiveCustomPriceIdr !== null ? effectiveCustomPriceIdr : activeServiceDef.priceIdr;

  const updateData: {
    patient_id?: string;
    slot_start?: string;
    slot_end?: string;
    status?: 'BOOKED' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'RESCHEDULED' | 'CANCELLED';
    notes?: string | null;
    package_type?: 'SINGLE_150K' | 'PACKAGE_3X_400K';
    amount_paid_idr?: number;
  } = {};

  if (reassignedPatientId) {
    updateData.patient_id = reassignedPatientId;
  }

  let isSlotChanged = false;
  let slotStartDate: Date | null = null;

  if (payload.slot_start) {
    slotStartDate = new Date(payload.slot_start);
    if (isNaN(slotStartDate.getTime())) {
      return {
        ok: false,
        httpStatus: 400,
        body: { error: 'Format tanggal slot baru tidak valid.', code: 'INVALID_DATE' },
      };
    }

    const currentStartMs = new Date(currentAppt.slot_start).getTime();
    if (slotStartDate.getTime() !== currentStartMs) {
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

      const hasCollision = await hasActiveSlotCollision(
        admin,
        payload.slot_start,
        newSlotEndIso,
        { excludeAppointmentId: appointmentId }
      );
      if (hasCollision) {
        return {
          ok: false,
          httpStatus: 409,
          body: {
            error: 'Slot sesi ini sudah terisi atau berbenturan dengan pasien lain. Pilih tanggal atau sesi lain.',
            code: 'SLOT_ALREADY_BOOKED',
          },
        };
      }

      updateData.slot_start = payload.slot_start;
      updateData.slot_end = newSlotEndIso;
      isSlotChanged = true;

      if (!payload.status) {
        updateData.status = 'CONFIRMED';
      }
    }
  }

  const requestedStatus = payload.status;
  if (requestedStatus) {
    updateData.status = requestedStatus;
  }

  if (
    payload.complaint_summary !== undefined ||
    payload.package_type ||
    payload.session_format ||
    payload.custom_price_idr !== undefined
  ) {
    const baseNote =
      payload.complaint_summary !== undefined
        ? payload.complaint_summary
        : existingMeta.cleanNotes;
    updateData.notes = encodeServiceNotes(
      baseNote,
      activeServiceKey,
      activeFormat,
      effectiveCustomPriceIdr
    );
  }

  if (payload.package_type) {
    updateData.package_type = toDbPackageType(activeServiceKey);
  }

  if (payload.amount_paid_idr !== undefined) {
    updateData.amount_paid_idr = payload.amount_paid_idr;
  } else if (requestedStatus === 'COMPLETED' && currentAppt.amount_paid_idr === 0) {
    updateData.amount_paid_idr = effectiveServicePriceIdr;
  }

  // 4. Execute appointment update (with automatic 23514 fallback if DB lacks CANCELLED check migration)
  let updatedAppt = null;
  let updateErr = null;

  if (Object.keys(updateData).length > 0) {
    const firstAttempt = await admin
      .from('appointments')
      .update(updateData)
      .eq('id', appointmentId)
      .select('id, patient_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes')
      .single();

    updatedAppt = firstAttempt.data;
    updateErr = firstAttempt.error;

    if (
      updateErr &&
      updateData.status === 'CANCELLED' &&
      (updateErr.code === '23514' ||
        updateErr.message?.includes('appointments_status_check') ||
        updateErr.message?.toLowerCase().includes('check constraint'))
    ) {
      // Fallback safely to RESCHEDULED (allowed in 001_initial_schema & releases idx_unique_active_slot)
      const currentNotes = updateData.notes !== undefined ? updateData.notes : currentAppt.notes;
      const cleanNote = (currentNotes || '').replace(/\[DIBATALKAN\]\s*/gi, '').trim();
      const fallbackData = {
        ...updateData,
        status: 'RESCHEDULED' as const,
        notes: cleanNote ? `[DIBATALKAN] ${cleanNote}` : '[DIBATALKAN]',
      };
      const retryAttempt = await admin
        .from('appointments')
        .update(fallbackData)
        .eq('id', appointmentId)
        .select('id, patient_id, slot_start, slot_end, package_type, status, amount_paid_idr, notes')
        .single();

      updatedAppt = retryAttempt.data;
      updateErr = retryAttempt.error;
      if (!updateErr) {
        updateData.status = 'RESCHEDULED';
      }
    }
  } else {
    updatedAppt = currentAppt;
  }

  if (updateErr) {
    if (
      updateErr.code === '23505' ||
      updateErr.message?.includes('idx_unique_active_slot') ||
      updateErr.message?.toLowerCase().includes('unique')
    ) {
      return {
        ok: false,
        httpStatus: 409,
        body: {
          error: 'Slot sesi ini sudah terisi pasien lain. Pilih tanggal atau sesi lain.',
          details: updateErr.message,
          code: 'SLOT_ALREADY_BOOKED',
        },
      };
    }

    return {
      ok: false,
      httpStatus: 500,
      body: {
        error: 'Gagal memperbarui reservasi jadwal.',
        details: updateErr.message || updateErr.details || 'Database update error',
        code: updateErr.code || 'UPDATE_ERROR',
      },
    };
  }

  // 5. Handle wa_queue synchronization & cancellation
  const isCancelledFlow =
    requestedStatus === 'CANCELLED' ||
    updateData.status === 'CANCELLED' ||
    updateData.status === 'NO_SHOW' ||
    (updateData.status === 'RESCHEDULED' && !isSlotChanged);

  if (isCancelledFlow) {
    await admin
      .from('wa_queue')
      .update({
        status: 'CANCELLED',
        last_error: `Appointment dibatalkan (${requestedStatus || updateData.status}). Antrean WA dibatalkan.`,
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

  // 6. Handle Slot Change WA notifications & always re-enqueue H-1 / H-2h reminders
  let waNotified = false;
  let waQueueSyncedCount = 0;

  if (isSlotChanged && slotStartDate && !isCancelledFlow) {
    await admin
      .from('wa_queue')
      .update({ status: 'CANCELLED', last_error: 'Jadwal dipindahkan oleh praktisi.' })
      .eq('appointment_id', appointmentId)
      .eq('status', 'PENDING');

    const nowMs = Date.now();
    const newWaQueue: WAQueueInsertRow[] = [];
    let rescheduleMsg = '';

    if (payload.notify_patient_wa && effectivePatient.whatsapp) {
      const formattedDateTime = formatWITADateTime(slotStartDate);

      // 100% Fonnte Free safe: ZERO https:// URLs, ZERO /intake/, ZERO PIN
      rescheduleMsg = `Halo *${effectivePatient.full_name}*, jadwal ${activeServiceDef.category === 'HIPNOTERAPI' ? 'Konseling & Hipnoterapi Klinis' : 'terapi'} Anda di *Ruang Pulih Makassar* telah disesuaikan oleh praktisi:

*Jadwal Baru:* ${formattedDateTime}
*${
        activeFormat === 'ONLINE'
          ? 'Format:* Online via Video Call'
          : activeFormat === 'HOMECARE'
          ? `Format:* Homecare (Kunjungan ke Rumah Pasien) — Estimasi Biaya Rp ${effectiveServicePriceIdr.toLocaleString('id-ID')}`
          : 'Lokasi Klinik:* Jl. Batua Raya 10B No. 9, Makassar (Cari "Ruang Pulih Makassar" di Google Maps)'
      }
*Paket:* ${activeServiceDef.label}${activeFormat === 'HOMECARE' ? ' [Homecare]' : ''}

Catatan: Tidak perlu mengisi formulir dari HP — pemeriksaan & pendataan keluhan dilakukan langsung saat sesi terapi.

Sampai jumpa di Ruang Pulih Makassar!`;

      newWaQueue.push({
        appointment_id: appointmentId,
        patient_id: effectivePatient.id,
        trigger_type: 'BOOKING',
        scheduled_for: new Date(nowMs).toISOString(),
        message_body: rescheduleMsg,
        status: 'PENDING',
        retry_count: 0,
      });
    }

    if (effectivePatient.whatsapp) {
      newWaQueue.push(
        ...buildPreVisitReminderInserts({
          appointmentId,
          patientId: effectivePatient.id,
          fullName: effectivePatient.full_name,
          slotStart: payload.slot_start!,
          serviceCategory: activeServiceDef.category,
          sessionFormat: activeFormat,
          packageType: updatedAppt?.package_type || currentAppt.package_type,
          notes: updatedAppt?.notes ?? currentAppt.notes,
          nowMs,
          hasBookingTicket: payload.notify_patient_wa,
        })
      );
    }

    if (newWaQueue.length > 0) {
      const { data: insertedQueue } = await admin
        .from('wa_queue')
        .insert(newWaQueue)
        .select('id, trigger_type');

      waQueueSyncedCount = (insertedQueue || []).length;

      const bookingQueueItem = (insertedQueue || []).find((q: { trigger_type: string }) => q.trigger_type === 'BOOKING');
      if (payload.notify_patient_wa && bookingQueueItem && process.env.FONNTE_TOKEN && effectivePatient.whatsapp) {
        try {
          const fonnteRes = await sendWhatsAppViaFonnte({
            target: effectivePatient.whatsapp,
            message: rescheduleMsg,
            timeoutMs: 8000,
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
  } else if (patientChanged && !isCancelledFlow && updateData.status !== 'COMPLETED') {
    // 7. Sync PENDING wa_queue rows when patient_phone or patient_name changed without slot change
    const { data: pendingRows } = await admin
      .from('wa_queue')
      .select('id, patient_id, message_body')
      .eq('appointment_id', appointmentId)
      .eq('status', 'PENDING');

    for (const row of pendingRows || []) {
      const rowUpdates: { patient_id: string; message_body?: string } = {
        patient_id: effectivePatient.id,
      };
      if (effectivePatient.full_name !== originalPatient.full_name && row.message_body) {
        rowUpdates.message_body = String(row.message_body).replaceAll(
          originalPatient.full_name,
          effectivePatient.full_name
        );
      }
      await admin.from('wa_queue').update(rowUpdates).eq('id', row.id);
      waQueueSyncedCount++;
    }
  }

  return {
    ok: true,
    httpStatus: 200,
    body: {
      success: true,
      appointment: updatedAppt,
      patient: {
        id: effectivePatient.id,
        full_name: effectivePatient.full_name,
        whatsapp: effectivePatient.whatsapp,
      },
      wa_notified: waNotified,
      wa_queue_synced_count: waQueueSyncedCount,
    },
  };
}
