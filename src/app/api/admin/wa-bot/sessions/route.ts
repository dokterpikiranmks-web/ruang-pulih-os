import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const admin = createAdminClient();

    // Fetch sessions ordered by last interaction
    const { data: sessions, error } = await admin
      .from('wa_bot_sessions')
      .select('*')
      .order('last_interaction_at', { ascending: false })
      .limit(30);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Attach latest message snippet for each session
    const phones = (sessions || []).map((s) => s.phone);
    const latestMessagesMap: Record<string, { role: string; content: string; created_at: string }> = {};

    if (phones.length > 0) {
      const { data: messages } = await admin
        .from('wa_bot_messages')
        .select('session_phone, role, content, created_at')
        .in('session_phone', phones)
        .order('created_at', { ascending: false });

      if (messages) {
        for (const msg of messages) {
          if (!latestMessagesMap[msg.session_phone]) {
            latestMessagesMap[msg.session_phone] = {
              role: msg.role,
              content: msg.content,
              created_at: msg.created_at,
            };
          }
        }
      }
    }

    const enhanced = (sessions || []).map((s) => ({
      ...s,
      last_message: latestMessagesMap[s.phone] || null,
    }));

    return NextResponse.json({ sessions: enhanced });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
