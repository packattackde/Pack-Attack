import { timingSafeEqual } from 'crypto';

const WEAK_DEFAULT_SECRETS = new Set(['your-secret-key', 'change-me', '']);

function bearerMatches(authHeader: string | null, expected: string): boolean {
  const prefix = 'Bearer ';
  if (!authHeader?.startsWith(prefix)) return false;
  const got = authHeader.slice(prefix.length);
  if (!got || got.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  } catch {
    return false;
  }
}

/**
 * Returns CRON_SECRET for bearer auth. In production, missing or weak secrets throw at call time.
 */
export function getCronSecret(): string {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  if (process.env.NODE_ENV === 'production') {
    if (!secret || WEAK_DEFAULT_SECRETS.has(secret)) {
      throw new Error('CRON_SECRET must be set to a strong value in production');
    }
    return secret;
  }
  return secret || 'dev-cron-secret-local-only';
}

export function isValidCronBearer(request: Request): boolean {
  try {
    return bearerMatches(request.headers.get('authorization'), getCronSecret());
  } catch {
    return false;
  }
}

export function isValidCronBearerFromHeader(authHeader: string | null): boolean {
  try {
    return bearerMatches(authHeader, getCronSecret());
  } catch {
    return false;
  }
}
