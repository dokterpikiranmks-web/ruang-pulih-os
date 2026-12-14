import crypto from 'crypto';

const DEV_FALLBACK_SECRET = 'ruang-pulih-session-secret-key-2026-wita';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari

function getPatientSessionSecret(): string {
  const configured = (process.env.PATIENT_SESSION_SECRET || '').trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === 'production') {
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (serviceKey) {
      // Derive an environment-unique secret so production never relies on a public repo literal
      return crypto
        .createHmac('sha256', serviceKey)
        .update('ruang-pulih-patient-session-v1')
        .digest('hex');
    }
    console.warn('[PatientAuth] PATIENT_SESSION_SECRET belum diatur pada environment production!');
  }

  return DEV_FALLBACK_SECRET;
}

/**
 * Sign a session token for a patient's magic_token using HMAC SHA-256.
 * Format: `<magic_token>.<timestamp>.<signature>`
 */
export function signPatientSession(magicToken: string): string {
  const secret = getPatientSessionSecret();
  const timestamp = Date.now().toString();
  const data = `${magicToken}:${timestamp}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('hex');

  return `${magicToken}.${timestamp}.${signature}`;
}

/**
 * Verify if a session cookie matches the magic_token, is within 30 days TTL,
 * and has a valid HMAC SHA-256 signature.
 */
export function verifyPatientSession(
  magicToken: string,
  cookieValue: string | undefined | null
): boolean {
  if (!cookieValue || !magicToken) return false;

  const parts = cookieValue.split('.');
  if (parts.length !== 3) return false;

  const [cookieMagicToken, timestampRaw, signature] = parts;
  if (cookieMagicToken !== magicToken) return false;
  if (!signature || signature.length !== 64 || !/^[0-9a-f]{64}$/i.test(signature)) return false;

  const issuedAtMs = Number(timestampRaw);
  if (!Number.isFinite(issuedAtMs) || issuedAtMs <= 0) return false;
  const ageMs = Date.now() - issuedAtMs;
  if (ageMs < -60_000 || ageMs > SESSION_MAX_AGE_MS) {
    return false;
  }

  // Verify HMAC signature
  const secret = getPatientSessionSecret();
  const expectedData = `${cookieMagicToken}:${timestampRaw}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(expectedData)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expectedSig, 'hex')
    );
  } catch {
    return false;
  }
}

/**
 * Verifies any non-expired, HMAC-signed patient session cookie (when magic_token is embedded in the cookie).
 */
export function verifyAnyPatientSessionCookie(
  cookieValue: string | undefined | null
): string | null {
  if (!cookieValue) return null;
  const parts = cookieValue.split('.');
  if (parts.length !== 3) return null;
  const [magicToken] = parts;
  if (!magicToken || magicToken.length < 6) return null;
  return verifyPatientSession(magicToken, cookieValue) ? magicToken : null;
}
