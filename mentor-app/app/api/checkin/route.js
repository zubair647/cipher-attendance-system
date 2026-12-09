import { NextResponse } from 'next/server';
import { callBackend } from '@cipher/shared';
import { getSession } from '../../../lib/session';

export const runtime = 'nodejs';

export async function POST(req) {
  const s = getSession();
  if (!s) return NextResponse.json({ error: 'Not logged in.' }, { status: 401 });

  const { photo, capturedAt, classes, method } = await req.json();
  if (!photo) return NextResponse.json({ error: 'A check-in photo is required.' }, { status: 400 });

  const photo_base64 = String(photo).replace(/^data:image\/[\w+.-]+;base64,/, '');
  const payload = { mentor_id: s.mentor_id, mentor_name: s.name, photo_base64 };
  // 'uploaded' = photo picked from the phone gallery (fallback); otherwise live.
  if (method === 'uploaded') payload.method = 'uploaded';
  // Real capture time from the phone, so a delayed upload records the right moment.
  if (capturedAt && capturedAt.date) payload.client_date = capturedAt.date;
  if (capturedAt && capturedAt.time) payload.client_time = capturedAt.time;
  // Mentor-reported number of classes today → drives the day's teaching hours.
  if (classes !== undefined && classes !== null && classes !== '') {
    const n = Number(classes);
    if (!Number.isInteger(n) || n < 0 || n > 12) {
      return NextResponse.json({ error: 'Classes today must be a whole number from 0 to 12.' }, { status: 400 });
    }
    payload.classes = n;
  }

  const r = await callBackend('checkIn', payload);
  if (r.error) return NextResponse.json({ error: r.error }, { status: 409 });
  return NextResponse.json({ ok: true, checkInAt: r.check_in_time, duplicate: !!r.duplicate });
}
