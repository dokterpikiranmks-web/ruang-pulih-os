'use client';

import { Calendar, MessageCircle } from 'lucide-react';
import { trackPixelEvent } from '@/lib/utils/meta-pixel';
import { getStoredUTM } from '@/lib/utils/utm';
import { buildClinicWaUrl } from '@/lib/config/clinic';

interface StickyMobileActionBarProps {
  onSelectSchedule: () => void;
}

export default function StickyMobileActionBar({
  onSelectSchedule,
}: StickyMobileActionBarProps) {
  const handleWhatsAppClick = () => {
    // 1. Mandatory Meta Pixel Lead event for WhatsApp Express conversions
    trackPixelEvent(
      'Lead',
      {
        content_name: 'wa_express_web',
      },
      'lead_wa_express'
    );

    // 2. Extract attribution reference tag from stored UTMs
    const utm = getStoredUTM();
    const refCode = utm.utm_content || utm.utm_campaign || utm.utm_source || 'web_direct';

    // 3. Compose friendly automatic WhatsApp message
    const message = `Halo Admin Ruang Pulih, saya melihat info dari Website Ruang Pulih Makassar dan ingin tanya/daftar sesi Totok Saraf.\n\n[Sumber: Website | Ref: ${refCode}]`;
    const waUrl = buildClinicWaUrl(message);

    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleScheduleClick = () => {
    // Track ViewContent on explicit user click to book schedule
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
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-gray-200 bg-white/95 px-3 py-2.5 shadow-2xl backdrop-blur-md md:hidden pb-[max(0.625rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-md items-center gap-2">
        {/* Tombol Cepat (Penyelamat Drop-Off via WA) */}
        <button
          type="button"
          onClick={handleWhatsAppClick}
          aria-label="Tanya atau Daftar via WhatsApp Klinik"
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95"
        >
          <MessageCircle className="h-4 w-4 shrink-0 fill-current" />
          <span className="truncate">Tanya / Daftar WA</span>
        </button>

        {/* Tombol Utama (Pilih Jadwal Online) */}
        <button
          type="button"
          onClick={handleScheduleClick}
          aria-label="Pilih Jadwal Online di Klinik"
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-klinik-primary px-3 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-klinik-primaryLight active:scale-95"
        >
          <Calendar className="h-4 w-4 shrink-0 text-klinik-gold" />
          <span className="truncate">Pilih Jadwal Online</span>
        </button>
      </div>
    </div>
  );
}
