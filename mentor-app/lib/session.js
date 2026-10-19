import { cookies } from 'next/headers';
import crypto from 'node:crypto';

const COOKIE = 'cipher_mentor_session';

// Cookies are SIGNED (HMAC-SHA256) so a session can't be forged to impersonate
// another mentor. Set a strong SESSION_SECRET in the environment (Vercel); the
// fallback only keeps local dev working and provides no real protection.
const SECRET = process.env.SESSION_SECRET || 'cipher-dev-fallback-change-me';

function sign(payloadB64) {
  return crypto.createHmac('sha256', SECRET).update(payloadB64).digest('base64url');
}

/** Parse + verify a signed token → the mentor object, or null if missing/tampered. */
function verify(raw) {
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 0) return null; // old/unsigned cookie → force re-login
  const payloadB64 = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = sign(payloadB64);
  if (sig.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Returns the logged-in mentor object { mentor_id, name, email, university } or null. */
export function getSession() {
  return verify(cookies().get(COOKIE)?.value);
}

export function setSessionCookie(mentor) {
  const payloadB64 = Buffer.from(JSON.stringify(mentor)).toString('base64url');
  const value = `${payloadB64}.${sign(payloadB64)}`;
  cookies().set(COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production', // HTTPS in prod; allow http://localhost in dev
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSessionCookie() {
  cookies().set(COOKIE, '', { path: '/', maxAge: 0 });
}

export { COOKIE };
