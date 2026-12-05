import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildManualWaUrl,
  normalizeFonnteTarget,
  sendWhatsAppMessage,
} from '@/lib/wa/fonnte';

export const dynamic = 'force-dynamic';

const SendProtocolWaSchema = z.object({
  whatsapp: z.string().min(8, 'Nomor WhatsApp pasien tidak valid'),
  message: z.string().min(10, 'Pesan ringkasan pemulihan terlalu pendek'),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const payload = SendProtocolWaSchema.parse(json);

    // Strip any URL to remain 100% compliant with Fonnte Free package rules
    const safeMessage = payload.message.replace(/https?:\/\/\S+/gi, '').trim();
    const target = normalizeFonnteTarget(payload.whatsapp);
    const manualWaUrl = buildManualWaUrl(target, safeMessage);

    const res = await sendWhatsAppMessage({
      target,
      message: safeMessage,
    });

    return NextResponse.json({
      success: res.success,
      message_id: res.messageId || null,
      error: res.error || null,
      manual_wa_url: manualWaUrl,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Data pengiriman WA tidak valid', details: err.errors },
        { status: 400 }
      );
    }
    console.error('[Send Protocol WA API] Error:', err);
    return NextResponse.json(
      { error: 'Gagal mengirim ringkasan via bot WhatsApp.' },
      { status: 500 }
    );
  }
}
