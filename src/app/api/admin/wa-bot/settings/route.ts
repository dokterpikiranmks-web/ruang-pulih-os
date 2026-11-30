import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';
import { DEFAULT_TRIGGER_KEYWORDS } from '@/lib/wa/receptionist-engine';

export const dynamic = 'force-dynamic';

const SettingsUpdateSchema = z.object({
  is_enabled: z.boolean().optional(),
  mode: z.enum(['MIXED_SAFE', 'DEDICATED_CLINIC']).optional(),
  trigger_keywords: z.array(z.string()).optional(),
});

export async function GET() {
  try {
    const admin = createAdminClient();
    const { data: settings, error } = await admin
      .from('wa_bot_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!settings) {
      // Return defaults if table is empty
      return NextResponse.json({
        id: 1,
        is_enabled: false,
        mode: 'MIXED_SAFE',
        trigger_keywords: DEFAULT_TRIGGER_KEYWORDS,
      });
    }

    return NextResponse.json(settings);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = SettingsUpdateSchema.parse(body);
    const admin = createAdminClient();

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (parsed.is_enabled !== undefined) updatePayload.is_enabled = parsed.is_enabled;
    if (parsed.mode !== undefined) updatePayload.mode = parsed.mode;
    if (parsed.trigger_keywords !== undefined) updatePayload.trigger_keywords = parsed.trigger_keywords;

    const { data, error } = await admin
      .from('wa_bot_settings')
      .upsert({
        id: 1,
        ...updatePayload,
      })
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, settings: data });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
