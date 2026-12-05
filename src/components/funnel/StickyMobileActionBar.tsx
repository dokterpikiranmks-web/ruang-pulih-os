'use client';

import { Calendar, MessageCircle } from 'lucide-react';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import { getStoredUTM } from '@/lib/utils/utm';
import { buildClinicWaUrl } from '@/lib/config/clinic';

interface StickyMobileActionBarProps {
  onSelectSchedule: () => void;
  hidden?: boolean;
}

export default function StickyMobileActionBar({
  onSelectSchedule,
  hidden = false,
}: StickyMobileActionBarProps) {
  if (hidden) return null;

  const handleWhatsAppClick = () => {
    trackPixelEvent(
      'Lead',
      {
        content_name: 'wa_express_web',
      },
      'lead_wa_express'
    );

    const utm = getStoredUTM();
    const refCode = utm.utm_content || utm.utm_campaign || utm.utm_source || 'web_direct';
    const message = `Halo Admin Ruang Pulih Makassar, saya melihat info dari Website dan ingin tanya/daftar sesi terapi.\n\n[Sumber: Website | Ref: ${refCode}]`;
    window.open(buildClinicWaUrl(message), '_blank', 'noopener,noreferrer');
  };

  const handleScheduleClick = () => {
    trackPixelEvent(
      'ViewContent',
      {
        content_name: 'triage_quiz',
        content_category: 'consultation_quiz',
      },
      'viewcontent_triage_quiz'
    );

    onSelectSchedule();
  };

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-klinik-border bg-white/95 px-3 py-2.5 shadow-2xl backdrop-blur-md md:hidden pb-[max(0.625rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-md items-center gap-2">
        <button
          type="button"
          onClick={handleWhatsAppClick}
          aria-label="Tanya via WhatsApp Klinik"
          className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3.5 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100 active:scale-95 shrink-0"
        >
          <MessageCircle className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>WA</span>
        </button>

        <button
          type="button"
          onClick={handleScheduleClick}
          aria-label="Tarif Jelas Mulai Rp 150rb Pilih Jadwal 30 Detik"
          className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-klinik-primary px-3.5 text-xs sm:text-sm font-extrabold text-white shadow-md transition hover:bg-klinik-primaryLight active:scale-[0.99]"
        >
          <Calendar className="h-4 w-4 shrink-0 text-klinik-gold" />
          <span className="truncate">Tarif Mulai Rp 150rb • Pilih Jadwal (30 Detik)</span>
        </button>
      </div>
    </div>
  );
}
