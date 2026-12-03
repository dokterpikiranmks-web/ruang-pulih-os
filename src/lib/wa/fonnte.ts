import { normalizeIndonesianPhone } from '@/lib/utils/phone';

export interface SendWhatsAppParams {
  target: string; // e.g. "6281929775939" or "081929775939"
  message: string;
  /**
   * @deprecated Paid-tier Fonnte parameter. Ignored by default on Free package
   * to prevent "invalid message request on free package" errors.
   */
  delay?: string;
  timeoutMs?: number; // default 8000ms
}

export interface FonnteSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
  rawResponse?: unknown;
}

export interface FonnteFreePayload {
  target: string;
  message: string;
}

export interface FonnteDeviceHealth {
  ok: boolean;
  status: 'CONNECTED' | 'DISCONNECTED' | 'TOKEN_ERROR' | 'MOCK' | 'ERROR';
  device?: string;
  device_masked?: string;
  name?: string;
  package?: string;
  quota?: string | number;
  reason?: string;
  checked_at: string;
}

/**
 * Normalizes target phone numbers to clean `628...` digits so Fonnte Free package
 * never needs `countryCode` or extra formatting parameters.
 */
export function normalizeFonnteTarget(rawTarget: string): string {
  const trimmed = String(rawTarget || '').trim();
  if (!trimmed) return '';

  const normalized = normalizeIndonesianPhone(trimmed);
  if (normalized.isValid) {
    return normalized.normalized;
  }

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Cleans message text to avoid control characters or formatting quirks
 * that can trigger gateway rejections on Fonnte Free package.
 */
export function sanitizeFonnteMessage(rawMessage: string): string {
  return String(rawMessage || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Builds the minimal Fonnte Free-package-compatible request payload.
 * Strictly includes ONLY `target` and `message` (omitting `delay`, `typing`,
 * `schedule`, `countryCode`, `url`, `file` which trigger "invalid message request on free package").
 */
export function buildFonnteFreePayload(params: SendWhatsAppParams): FonnteFreePayload {
  return {
    target: normalizeFonnteTarget(params.target),
    message: sanitizeFonnteMessage(params.message),
  };
}

/**
 * Builds a 1-click wa.me fallback URL with full pre-filled message text.
 */
export function buildManualWaUrl(targetPhone: string, message: string): string {
  const normalized = normalizeFonnteTarget(targetPhone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

/**
 * Identifies permanent Fonnte API errors that should immediately surface as FAILED
 * rather than waiting for 3 cron retries.
 */
export function isPermanentFonnteError(errorMessage?: string | null): boolean {
  if (!errorMessage) return false;
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes('token invalid') ||
    lower.includes('invalid token') ||
    lower.includes('invalid message request') ||
    lower.includes('free package') ||
    lower.includes('target invalid') ||
    lower.includes('belum dikonfigurasi') ||
    lower.includes('tidak valid')
  );
}

function maskPhoneNumber(phone?: string): string | undefined {
  if (!phone) return undefined;
  const s = String(phone).trim();
  if (s.length <= 6) return s;
  return `${s.slice(0, 5)}****${s.slice(-3)}`;
}

/**
 * Checks live Fonnte device connection status via POST https://api.fonnte.com/device.
 * Never logs or returns FONNTE_TOKEN.
 */
export async function checkFonnteDeviceStatus(
  timeoutMs: number = 4000
): Promise<FonnteDeviceHealth> {
  const token = process.env.FONNTE_TOKEN;
  const checked_at = new Date().toISOString();

  if (!token || token.trim() === '' || token.includes('placeholder')) {
    return {
      ok: false,
      status: 'MOCK',
      reason: 'FONNTE_TOKEN belum dikonfigurasi pada environment.',
      checked_at,
    };
  }

  try {
    const signal =
      typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(timeoutMs)
        : undefined;

    const res = await fetch('https://api.fonnte.com/device', {
      method: 'POST',
      headers: {
        Authorization: token,
      },
      signal,
    });

    const data = await res.json().catch(() => ({}));
    const rawReason = String(data.reason || data.message || '').trim();
    const deviceStatus = String(data.device_status || '').toLowerCase();

    if (data.status === false || rawReason.toLowerCase().includes('token invalid')) {
      return {
        ok: false,
        status: 'TOKEN_ERROR',
        reason: rawReason || 'Token Fonnte tidak valid atau sudah diganti.',
        checked_at,
      };
    }

    if (deviceStatus === 'connect' || deviceStatus === 'connected') {
      const normalizedDevice = data.device ? normalizeFonnteTarget(String(data.device)) : undefined;
      return {
        ok: true,
        status: 'CONNECTED',
        device: normalizedDevice,
        device_masked: maskPhoneNumber(normalizedDevice),
        name: data.name ? String(data.name) : undefined,
        package: data.package ? String(data.package) : undefined,
        quota: data.quota,
        checked_at,
      };
    }

    const normalizedDevice = data.device ? normalizeFonnteTarget(String(data.device)) : undefined;
    return {
      ok: false,
      status: 'DISCONNECTED',
      device: normalizedDevice,
      device_masked: maskPhoneNumber(normalizedDevice),
      name: data.name ? String(data.name) : undefined,
      package: data.package ? String(data.package) : undefined,
      quota: data.quota,
      reason:
        rawReason ||
        `Perangkat Fonnte berstatus "${data.device_status || 'disconnect'}". Scan ulang QR WhatsApp di dashboard Fonnte.`,
      checked_at,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 'ERROR',
      reason: errMsg.includes('aborted') ? 'Cek status Fonnte timeout (>4s)' : errMsg,
      checked_at,
    };
  }
}

/**
 * Sends a WhatsApp message via official Fonnte REST API using a Free-package-safe payload.
 */
export async function sendWhatsAppMessage(
  params: SendWhatsAppParams
): Promise<FonnteSendResult> {
  const token = process.env.FONNTE_TOKEN;
  const payload = buildFonnteFreePayload(params);

  if (!payload.target || !payload.message) {
    return {
      success: false,
      error: 'Target nomor WhatsApp atau isi pesan tidak valid.',
    };
  }

  // Mock fallback for CI/testing when token is not provided
  if (!token || token.trim() === '' || token.includes('placeholder')) {
    console.log(`[Fonnte Mock] Sending to ${payload.target}: ${payload.message.slice(0, 60)}...`);
    return {
      success: true,
      messageId: `mock-fonnte-${Date.now()}`,
    };
  }

  try {
    const formData = new FormData();
    formData.append('target', payload.target);
    formData.append('message', payload.message);

    if (process.env.FONNTE_ALLOW_PAID_PARAMS === 'true' && params.delay) {
      formData.append('delay', params.delay);
    }

    const timeoutMs = params.timeoutMs || 8000;
    const signal =
      typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(timeoutMs)
        : undefined;

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
      },
      body: formData,
      signal,
    });

    const data = await res.json().catch(() => ({}));

    const isExplicitFalse = data.status === false || data.status === 'false';
    if (!isExplicitFalse && res.ok && (data.status === true || data.status === 'true' || data.id)) {
      return {
        success: true,
        messageId: data.id || (Array.isArray(data.id) ? data.id[0] : `fonnte-${Date.now()}`),
        rawResponse: data,
      };
    } else {
      const errReason =
        data.reason ||
        data.message ||
        data.detail ||
        (typeof data === 'object' ? JSON.stringify(data) : 'Gagal mengirim via Fonnte');
      console.warn(`[Fonnte] Error response:`, data);
      return {
        success: false,
        error: String(errReason),
        rawResponse: data,
      };
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[Fonnte] Network / Fetch error:', errMsg);
    return {
      success: false,
      error: errMsg.includes('aborted') ? `Pengiriman timeout (>${Math.round((params.timeoutMs || 8000) / 1000)}s)` : errMsg,
    };
  }
}

export const sendWhatsAppViaFonnte = sendWhatsAppMessage;
