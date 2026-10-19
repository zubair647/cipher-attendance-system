import { NextResponse } from 'next/server';

const PUBLIC_PATHS = ['/login'];
const COOKIE = 'cipher_mentor_session';
const SECRET = process.env.SESSION_SECRET || 'cipher-dev-fallback-change-me';

function bytesToB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// A session is valid iff the HMAC signature verifies — i.e. this app minted it,
// so a forged cookie can no longer impersonate a mentor. (Edge runtime = Web
// Crypto only, so this is async.)
async function isValidSession(value) {
  if (!value) return false;
  const dot = value.lastIndexOf('.');
  if (dot < 0) return false; // old/unsigned cookie → treat as logged out
  const payloadB64 = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
    return bytesToB64url(new Uint8Array(mac)) === sig;
  } catch {
    return false;
  }
}

export async function middleware(req) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith('/api/') || pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }
  const valid = await isValidSession(req.cookies.get(COOKIE)?.value);
  const isPublic = PUBLIC_PATHS.includes(pathname);

  if (!valid && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    const res = NextResponse.redirect(url);
    res.cookies.set(COOKIE, '', { path: '/', maxAge: 0 }); // clear any stale/invalid cookie
    return res;
  }
  if (valid && isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = '/';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)'],
};
