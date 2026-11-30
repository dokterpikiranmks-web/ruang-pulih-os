import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { normalizeIndonesianPhone } from '@/lib/utils/phone';

export const dynamic = 'force-dynamic';

const AddBlacklistSchema = z.object({
  phone: z.string().min(8),
  label: z.string().optional().default('Pribadi / Keluarga'),
});

export async function GET() {
  try {
    const admin = createAdminClient();
    const { data: list, error } = await admin
      .from('wa_bot_ignored_numbers')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return NextResponse.json({ blacklist: list || [] });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { phone: rawPhone, label } = AddBlacklistSchema.parse(body);

    const phoneResult = normalizeIndonesianPhone(rawPhone);
    if (!phoneResult.isValid) {
      return NextResponse.json(
        { error: 'Format nomor telepon tidak valid. Gunakan contoh: 08123456789' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('wa_bot_ignored_numbers')
      .insert({
        phone: phoneResult.normalized,
        label,
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505' || error.message.includes('unique')) {
        return NextResponse.json(
          { error: 'Nomor ini sudah ada dalam daftar pribadi/keluarga.' },
          { status: 409 }
        );
      }
      throw error;
    }

    return NextResponse.json({ success: true, item: data });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID blacklist diperlukan' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from('wa_bot_ignored_numbers')
      .delete()
      .eq('id', id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
