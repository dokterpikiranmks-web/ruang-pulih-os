import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import {
  applyAppointmentPatch,
  EditAppointmentSchema,
} from '@/lib/appointments/admin-edit';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await Promise.resolve(params);
    const appointmentId = resolvedParams.id;

    if (!appointmentId) {
      return NextResponse.json(
        { error: 'ID Reservasi wajib diisi.', code: 'INVALID_ID' },
        { status: 400 }
      );
    }

    const json = await request.json();
    const payload = EditAppointmentSchema.parse(json);

    const admin = createAdminClient();
    const result = await applyAppointmentPatch(admin, appointmentId, payload);

    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: err.errors[0]?.message || 'Validasi input gagal.',
          details: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; '),
        },
        { status: 400 }
      );
    }

    console.error('[Admin Appointment Edit] Unexpected error:', err);
    return NextResponse.json(
      {
        error: 'Terjadi kesalahan server saat memperbarui reservasi.',
        details: (err as Error).message,
      },
      { status: 500 }
    );
  }
}
