import { NextResponse } from 'next/server';
import { callBackend } from '@cipher/shared';
import { getSession } from '../../../../lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Returns the logged-in mentor's OWN check-in / check-out photo for today, as a
// data URL. We verify the requested photo id matches this mentor's record for
// today before fetching it — so a mentor can only ever see their own photo.
export async function GET(req, { params }) {
  const s = getSession();
  if (!s) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const id = String(params.id || '');
  const st = await callBackend('getMentorStatus', { mentor_id: s.mentor_id });
  const rec = st && st.record;
  if (!rec || (String(rec.check_in_photo_id) !== id && String(rec.check_out_photo_id) !== id)) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  const r = await callBackend('getPhoto', { photo_id: id });
  if (r.error || !r.base64) return NextResponse.json({ error: r.error || 'Photo not found.' }, { status: 404 });
  return NextResponse.json({ dataUrl: `data:${r.mimeType || 'image/jpeg'};base64,${r.base64}` });
}
