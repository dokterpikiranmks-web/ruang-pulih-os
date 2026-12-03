import { normalizeIndonesianPhone } from '@/lib/utils/phone';

export interface SendWhatsAppParams {
  target: string; // e.g. "6281929775939" or "081929775939"
  message: string;
  /**
   * @deprecated Paid-tier Fonnte parameter. Ignored by default on Free package
   * to prevent "invalid message request on free package" errors.
   */
  delay?: string;
  timeoutMs?: number; // default 5000ms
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

    // Paid-tier options are disabled by default so Free package devices never fail with
    // "invalid message request on free package".
    if (process.env.FONNTE_ALLOW_PAID_PARAMS === 'true' && params.delay) {
      formData.append('delay', params.delay);
    }

    const timeoutMs = params.timeoutMs || 5000;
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

    const data = await res.json();

    if (res.ok && (data.status === true || data.status === 'true' || data.id)) {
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
      error: errMsg.includes('aborted') ? 'Pengiriman timeout (>5s)' : errMsg,
    };
  }
}

export const sendWhatsAppViaFonnte = sendWhatsAppMessage;
