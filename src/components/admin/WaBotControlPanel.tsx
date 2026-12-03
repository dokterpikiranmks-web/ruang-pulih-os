'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Bot,
  Power,
  Shield,
  Copy,
  Check,
  Pause,
  Play,
  UserX,
  Plus,
  Trash2,
  ExternalLink,
  MessageSquare,
  Clock,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { formatWITADateTime } from '@/lib/utils/timezone';
import { CLINIC_WA_DISPLAY } from '@/lib/config/clinic';

interface BotSettings {
  id: number;
  is_enabled: boolean;
  mode: 'MIXED_SAFE' | 'DEDICATED_CLINIC';
  trigger_keywords: string[];
}

interface BotSessionItem {
  id: string;
  phone: string;
  sender_name: string | null;
  status: 'BOT_ACTIVE' | 'HUMAN_HANDOVER' | 'PAUSED';
  paused_until: string | null;
  source_attribution: string | null;
  draft_data?: {
    service_route?: string;
    handover_reason?: string;
    lead_summary?: string;
  } | null;
  last_interaction_at: string;
  last_message?: {
    role: string;
    content: string;
    created_at: string;
  } | null;
}

interface IgnoredNumberItem {
  id: string;
  phone: string;
  label: string | null;
  created_at: string;
}

interface FonnteHealthState {
  ok: boolean;
  status: 'CONNECTED' | 'DISCONNECTED' | 'TOKEN_ERROR' | 'MOCK' | 'ERROR';
  device?: string;
  device_masked?: string;
  name?: string;
  package?: string;
  quota?: string | number;
  reason?: string;
}

export default function WaBotControlPanel() {
  const [settings, setSettings] = useState<BotSettings | null>(null);
  const [sessions, setSessions] = useState<BotSessionItem[]>([]);
  const [blacklist, setBlacklist] = useState<IgnoredNumberItem[]>([]);
  const [fonnteHealth, setFonnteHealth] = useState<FonnteHealthState | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Blacklist form
  const [newPhone, setNewPhone] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [isAddingBlacklist, setIsAddingBlacklist] = useState(false);

  // Toggle action loading map
  const [togglingPhones, setTogglingPhones] = useState<Record<string, boolean>>({});

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/fonnte`
      : 'https://ruang-pulih-os.vercel.app/api/webhooks/fonnte';

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [resSettings, resSessions, resBlacklist, resHealth] = await Promise.all([
        fetch('/api/admin/wa-bot/settings'),
        fetch('/api/admin/wa-bot/sessions'),
        fetch('/api/admin/wa-bot/blacklist'),
        fetch('/api/admin/wa-bot/health', { cache: 'no-store' }),
      ]);

      if (resSettings.ok) {
        const data = await resSettings.json();
        setSettings(data);
      }
      if (resSessions.ok) {
        const data = await resSessions.json();
        setSessions(data.sessions || []);
      }
      if (resBlacklist.ok) {
        const data = await resBlacklist.json();
        setBlacklist(data.blacklist || []);
      }
      if (resHealth.ok) {
        const data = await resHealth.json();
        setFonnteHealth(data);
      }
    } catch (err) {
      console.error('[WaBotPanel] Load error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateBotSettings = async (updates: Partial<BotSettings>) => {
    if (!settings) return;
    setIsSavingSettings(true);
    try {
      const res = await fetch('/api/admin/wa-bot/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const data = await res.json();
        setSettings(data.settings);
      } else {
        const err = await res.json();
        alert(`Gagal menyimpan pengaturan: ${err.error || 'Terjadi kesalahan'}`);
      }
    } catch (err) {
      alert(`Gagal: ${(err as Error).message}`);
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleToggleTakeover = async (phone: string, currentStatus: string) => {
    const isCurrentlyHuman = currentStatus === 'HUMAN_HANDOVER';
    const action = isCurrentlyHuman ? 'RESUME_BOT' : 'PAUSE_FOR_HUMAN';

    setTogglingPhones((prev) => ({ ...prev, [phone]: true }));
    try {
      const res = await fetch('/api/admin/wa-bot/sessions/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, action }),
      });
      if (res.ok) {
        // Refresh sessions list
        const resSessions = await fetch('/api/admin/wa-bot/sessions');
        if (resSessions.ok) {
          const data = await resSessions.json();
          setSessions(data.sessions || []);
        }
      } else {
        const err = await res.json();
        alert(`Gagal: ${err.error}`);
      }
    } catch (err) {
      alert(`Error: ${(err as Error).message}`);
    } finally {
      setTogglingPhones((prev) => ({ ...prev, [phone]: false }));
    }
  };

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhone.trim()) return;

    setIsAddingBlacklist(true);
    try {
      const res = await fetch('/api/admin/wa-bot/blacklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: newPhone.trim(),
          label: newLabel.trim() || 'Pribadi / Keluarga',
        }),
      });

      if (res.ok) {
        setNewPhone('');
        setNewLabel('');
        // Refresh blacklist
        const resBlacklist = await fetch('/api/admin/wa-bot/blacklist');
        if (resBlacklist.ok) {
          const data = await resBlacklist.json();
          setBlacklist(data.blacklist || []);
        }
      } else {
        const err = await res.json();
        alert(err.error || 'Gagal menambahkan nomor blacklist');
      }
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsAddingBlacklist(false);
    }
  };

  const handleDeleteBlacklist = async (id: string) => {
    if (!confirm('Hapus nomor ini dari daftar kebal bot?')) return;
    try {
      const res = await fetch(`/api/admin/wa-bot/blacklist?id=${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setBlacklist((prev) => prev.filter((item) => item.id !== id));
      }
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const copyWebhookUrl = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Quick Status */}
      <div className="rounded-2xl border border-klinik-border bg-white p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-klinik-primary">
                  AI Resepsionis WhatsApp 24 Jam
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    settings?.is_enabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {settings?.is_enabled ? '● AKTIF (ONLINE)' : '○ NONAKTIF (OFF)'}
                </span>
              </div>
              <p className="text-xs text-klinik-muted mt-0.5">
                Dual-Layanan (Totok Saraf + Hipnoterapi Klinis) • Nomor Bot Klinik: <strong className="font-mono text-emerald-700">{CLINIC_WA_DISPLAY}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-gray-500 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        {/* Live Fonnte Device Health Indicator */}
        {fonnteHealth && (
          <div
            className={`mt-4 rounded-xl border p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              fonnteHealth.status === 'CONNECTED'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2">
              <AlertCircle
                className={`h-4 w-4 shrink-0 mt-0.5 sm:mt-0 ${
                  fonnteHealth.status === 'CONNECTED' ? 'text-emerald-600' : 'text-red-600'
                }`}
              />
              <div>
                <span className="font-bold">
                  {fonnteHealth.status === 'CONNECTED'
                    ? `Fonnte: CONNECTED (${fonnteHealth.device || CLINIC_WA_DISPLAY})`
                    : `Fonnte: ${fonnteHealth.status} — Pengiriman Bot WA Terganggu`}
                </span>
                {fonnteHealth.package && (
                  <span className="ml-2 rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold border border-current/20">
                    Paket: {fonnteHealth.package}
                  </span>
                )}
                {fonnteHealth.reason && (
                  <p className="text-[11px] opacity-90 mt-0.5">{fonnteHealth.reason}</p>
                )}
              </div>
            </div>
            <span className="text-[10px] font-mono opacity-75 shrink-0">
              {fonnteHealth.quota !== undefined ? `Kuota: ${fonnteHealth.quota}` : ''}
            </span>
          </div>
        )}

        {/* Master Switches Grid */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-100">
          {/* Switch 1: Sakelar Utama (ON / OFF) */}
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50/60 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-bold text-sm text-gray-900">
                <Power className="h-4 w-4 text-emerald-600" />
                <span>Sakelar Utama AI Bot</span>
              </div>
              <p className="text-xs text-gray-500">
                Nyalakan saat Anda siap bot membalas pesan masuk.
              </p>
            </div>

            <button
              type="button"
              disabled={isSavingSettings || !settings}
              onClick={() => updateBotSettings({ is_enabled: !settings?.is_enabled })}
              className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                settings?.is_enabled ? 'bg-emerald-600' : 'bg-gray-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  settings?.is_enabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Switch 2: Sakelar Mode Nomor (Campuran vs Khusus) */}
          <div className="rounded-xl border border-gray-200 p-4 bg-gray-50/60 flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-bold text-sm text-gray-900">
                <Shield className="h-4 w-4 text-klinik-primary" />
                <span>Mode Proteksi Nomor</span>
              </div>
              <p className="text-xs text-gray-500">
                {settings?.mode === 'MIXED_SAFE'
                  ? 'Aman Nomor Campuran (Hanya balas chat klinik)'
                  : 'Nomor Khusus Klinik (Balas semua chat)'}
              </p>
            </div>

            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-gray-200 text-[11px] font-bold">
              <button
                type="button"
                disabled={isSavingSettings}
                onClick={() => updateBotSettings({ mode: 'MIXED_SAFE' })}
                className={`px-2.5 py-1 rounded-lg transition ${
                  settings?.mode === 'MIXED_SAFE'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Campuran (Aman)
              </button>
              <button
                type="button"
                disabled={isSavingSettings}
                onClick={() => updateBotSettings({ mode: 'DEDICATED_CLINIC' })}
                className={`px-2.5 py-1 rounded-lg transition ${
                  settings?.mode === 'DEDICATED_CLINIC'
                    ? 'bg-klinik-primary text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Khusus Klinik
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Webhook Setup Box */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-blue-600" />
          <h3 className="text-base font-bold text-blue-950">
            Pengaturan Webhook Fonnte (Tautan Masuk)
          </h3>
        </div>

        <p className="text-xs text-blue-900 leading-relaxed">
          Tempelkan URL Webhook di bawah ini ke dashboard Fonnte Anda agar setiap pesan WhatsApp yang masuk langsung diteruskan ke sistem AI Ruang Pulih OS:
        </p>

        {/* Copy URL Box */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white p-2.5 rounded-xl border border-blue-200 shadow-xs">
          <div className="flex-1 font-mono text-xs text-gray-800 px-2 py-1 break-all select-all">
            {webhookUrl}
          </div>
          <button
            type="button"
            onClick={copyWebhookUrl}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs shrink-0 transition"
          >
            {copiedWebhook ? (
              <>
                <Check className="h-4 w-4 text-white" />
                <span>Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>Salin URL Webhook</span>
              </>
            )}
          </button>
        </div>

        {/* 3 Step Guide */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
          <div className="bg-white/80 p-3.5 rounded-xl border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800">Langkah 1:</span>
            <p className="text-gray-700">
              Buka menu <strong>Device</strong> di dashboard Fonnte, pilih perangkat aktif klinik Anda.
            </p>
          </div>
          <div className="bg-white/80 p-3.5 rounded-xl border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800">Langkah 2:</span>
            <p className="text-gray-700">
              Klik <strong>Edit</strong>, lalu paste URL di atas ke kolom <strong>Webhook URL</strong>.
            </p>
          </div>
          <div className="bg-white/80 p-3.5 rounded-xl border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800">Langkah 3:</span>
            <p className="text-gray-700">
              Nyalakan opsi <strong>Auto Read</strong> & simpan. Bot langsung siap siaga 24 jam!
            </p>
          </div>
        </div>
      </div>

      {/* 3. Active Sessions & 1-Click Takeover */}
      <div className="rounded-2xl border border-klinik-border bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-klinik-primary">
              Daftar Obrolan Pasien & Kendali Bot
            </h3>
            <p className="text-xs text-klinik-muted">
              Pantau obrolan real-time. Anda bisa mengambil alih obrolan kapan saja dengan 1 klik.
            </p>
          </div>
          <span className="text-xs bg-gray-100 text-gray-700 px-2.5 py-1 rounded-full font-bold self-start">
            {sessions.length} Nomor Terpantau
          </span>
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-klinik-primary" />
            <span>Memuat data obrolan...</span>
          </div>
        ) : sessions.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400">
            Belum ada nomor yang berinteraksi dengan bot.
          </div>
        ) : (
          <div className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-100">
            {sessions.map((sess) => {
              const isHandover = sess.status === 'HUMAN_HANDOVER';
              const isPaused = sess.status === 'PAUSED';
              const isToggling = togglingPhones[sess.phone] || false;

              return (
                <div
                  key={sess.id}
                  className="p-4 hover:bg-gray-50/60 transition flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900 text-sm">
                        {sess.sender_name || 'Pasien'}
                      </span>
                      <span className="font-mono text-gray-500">({sess.phone})</span>

                      {/* Status Badge */}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isHandover
                            ? 'bg-amber-100 text-amber-800'
                            : isPaused
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isHandover
                          ? '👤 Diambil Alih Admin'
                          : isPaused
                          ? '⏸️ Sesi Terjeda (Paused)'
                          : '🤖 Bot Aktif'}
                      </span>

                      {/* Source Badge */}
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border ${
                          sess.source_attribution?.includes('web')
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {sess.source_attribution?.includes('web')
                          ? `🌐 Iklan / Website (${sess.source_attribution})`
                          : '💬 WA Langsung'}
                      </span>

                      {/* Service Route / Handover Reason Badge */}
                      {sess.draft_data?.service_route && (
                        <span className="rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold">
                          {sess.draft_data.service_route === 'HIPNOTERAPI'
                            ? '🧠 Hipnoterapi'
                            : sess.draft_data.service_route === 'TOTOK_SARAF'
                            ? '🌿 Totok Saraf'
                            : '❓ Ambigu'}
                        </span>
                      )}
                      {sess.draft_data?.handover_reason && isHandover && (
                        <span className="rounded-md bg-red-50 text-red-700 border border-red-200 px-1.5 py-0.5 text-[10px] font-bold">
                          {sess.draft_data.handover_reason === 'CRISIS'
                            ? '🚨 Krisis Psikologis'
                            : sess.draft_data.handover_reason === 'MEDICAL_EMERGENCY'
                            ? '🚨 Darurat Medis'
                            : sess.draft_data.handover_reason === 'ONLINE_OR_HIGH_TICKET_PAYMENT'
                            ? '💳 Online / Transfer Paket'
                            : '💬 Butuh Praktisi'}
                        </span>
                      )}
                    </div>

                    {/* Last message snippet */}
                    {sess.last_message && (
                      <p className="text-gray-600 truncate max-w-xl">
                        <span className="font-semibold text-gray-700">
                          {sess.last_message.role === 'user' ? 'Pasien: ' : 'Bot: '}
                        </span>
                        {sess.last_message.content}
                      </p>
                    )}

                    <div className="flex items-center gap-3 text-[11px] text-gray-400">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatWITADateTime(sess.last_interaction_at)}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0">
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => handleToggleTakeover(sess.phone, sess.status)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition shadow-xs ${
                        isHandover
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {isToggling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isHandover ? (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>Aktifkan Kembali AI</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          <span>Pause Bot (Saya Balas Sendiri)</span>
                        </>
                      )}
                    </button>

                    <a
                      href={`https://wa.me/${sess.phone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold transition"
                      title="Buka Chat WhatsApp Web"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Buka WA</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Ignored Numbers (Blacklist) Manager */}
      <div className="rounded-2xl border border-klinik-border bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <UserX className="h-5 w-5 text-klinik-primary" />
          <h3 className="text-base font-bold text-klinik-primary">
            Daftar Nomor Pribadi / Keluarga (Kebal Bot 100%)
          </h3>
        </div>
        <p className="text-xs text-klinik-muted leading-relaxed">
          Nomor yang didaftarkan di sini <strong>tidak akan pernah</strong> dibalas oleh AI Bot dalam situasi apa pun, sehingga percakapan pribadi, keluarga, atau rekan kerja tetap 100% alami tanpa gangguan.
        </p>

        {/* Add Form */}
        <form onSubmit={handleAddBlacklist} className="flex flex-col sm:flex-row items-center gap-2 pt-1">
          <input
            type="text"
            placeholder="Nomor HP (contoh: 08123456789)"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            className="w-full sm:w-60 rounded-xl border border-gray-300 p-2 text-xs font-mono font-medium outline-none focus:border-klinik-primary"
            required
          />
          <input
            type="text"
            placeholder="Label (contoh: Istri / Rekan Bisnis)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            className="w-full sm:w-60 rounded-xl border border-gray-300 p-2 text-xs font-medium outline-none focus:border-klinik-primary"
          />
          <button
            type="submit"
            disabled={isAddingBlacklist}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-klinik-primary hover:bg-klinik-primaryLight text-white font-bold rounded-xl text-xs transition disabled:opacity-50"
          >
            {isAddingBlacklist ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5 text-klinik-gold" />
            )}
            <span>Tambah Nomor Kebal</span>
          </button>
        </form>

        {/* Blacklist Items List */}
        <div className="pt-2">
          {blacklist.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-xs text-gray-400">
              Belum ada nomor pribadi yang didaftarkan.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {blacklist.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 flex items-center justify-between text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-mono font-bold text-gray-900">{item.phone}</div>
                    <div className="text-[11px] text-gray-500">{item.label || 'Pribadi'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteBlacklist(item.id)}
                    className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition"
                    title="Hapus dari daftar kebal"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
