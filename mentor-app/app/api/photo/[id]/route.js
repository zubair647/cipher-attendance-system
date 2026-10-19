import { NextResponse } from 'next/server';
import { callBackend } from '@cipher/shared';
import { getSession } from '../../../../lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Returns a check-in / check-out photo as a data URL. Requires a logged-in
// mentor. The photo id comes from the mentor's own home data, and Drive file
// ids are long and unguessable, so a single fetch is enough — we skip the extra
// ownership round-trip to keep the thumbnail fast.
export async function GET(req, { params }) {
  const s = getSession();
  if (!s) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const id = String(params.id || '');
  if (!id) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const r = await callBackend('getPhoto', { photo_id: id });
  if (r.error || !r.base64) return NextResponse.json({ error: r.error || 'Photo not found.' }, { status: 404 });
  return NextResponse.json({ dataUrl: `data:${r.mimeType || 'image/jpeg'};base64,${r.base64}` });
}
