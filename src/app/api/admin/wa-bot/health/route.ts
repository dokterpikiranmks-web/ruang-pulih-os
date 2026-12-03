import { NextResponse } from 'next/server';
import { checkFonnteDeviceStatus } from '@/lib/wa/fonnte';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const health = await checkFonnteDeviceStatus(4000);
    return NextResponse.json({
      success: true,
      ...health,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        ok: false,
        status: 'ERROR',
        reason: (err as Error).message || 'Gagal memeriksa kesehatan perangkat Fonnte.',
        checked_at: new Date().toISOString(),
      },
      { status: 200 }
    );
  }
}
