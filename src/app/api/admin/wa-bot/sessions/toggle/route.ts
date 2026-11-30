import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const ToggleSessionSchema = z.object({
  phone: z.string().min(8),
  action: z.enum(['PAUSE_FOR_HUMAN', 'RESUME_BOT']),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { phone, action } = ToggleSessionSchema.parse(body);

    const admin = createAdminClient();
    const now = new Date();

    if (action === 'PAUSE_FOR_HUMAN') {
      // Pause bot for 24 hours so human admin takes over
      const pausedUntil24h = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      const { error } = await admin
        .from('wa_bot_sessions')
        .update({
          status: 'HUMAN_HANDOVER',
          paused_until: pausedUntil24h,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      if (error) throw error;
      return NextResponse.json({ success: true, status: 'HUMAN_HANDOVER' });
    } else {
      // Resume bot
      const { error } = await admin
        .from('wa_bot_sessions')
        .update({
          status: 'BOT_ACTIVE',
          paused_until: null,
          updated_at: now.toISOString(),
        })
        .eq('phone', phone);

      if (error) throw error;
      return NextResponse.json({ success: true, status: 'BOT_ACTIVE' });
    }
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
