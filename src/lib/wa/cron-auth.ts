/**
 * Case-insensitive, whitespace-safe Authorization verification for WA Cron Worker.
 * Supports:
 *   1. Authorization: Bearer <CRON_SECRET> (case-insensitive header & scheme, trimmed)
 *   2. x-cron-secret: <CRON_SECRET> (alternative header, trimmed)
 */
export function extractCronToken(headers: Headers): string | null {
  let rawAuth: string | null = null;
  let rawAlt: string | null = null;

  headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'authorization' && !rawAuth) {
      rawAuth = value;
    } else if (lowerKey === 'x-cron-secret' && !rawAlt) {
      rawAlt = value;
    }
  });

  if (rawAuth) {
    const trimmedAuth = String(rawAuth).trim();
    const bearerMatch = trimmedAuth.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch?.[1]) {
      return bearerMatch[1].trim();
    }
  }

  if (rawAlt) {
    const trimmedAlt = String(rawAlt).trim();
    if (trimmedAlt) return trimmedAlt;
  }

  return null;
}

export function isAuthorizedCronRequest(headers: Headers, rawSecret?: string): boolean {
  const expectedSecret = (rawSecret ?? process.env.CRON_SECRET ?? '').trim();
  if (!expectedSecret) return false;

  const providedToken = extractCronToken(headers);
  if (!providedToken) return false;

  return providedToken === expectedSecret;
}
