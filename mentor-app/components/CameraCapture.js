'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { addCapture, removeCapture } from '../lib/outbox';

const IST = 'Asia/Kolkata';
function istParts(d) {
  return {
    date: d.toLocaleDateString('en-CA', { timeZone: IST }),
    time: d.toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

export default function CameraCapture({ mode, universityCode, expectedClasses = null }) {
  const router = useRouter();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  // Check-in starts on the "how many classes" step; check-out goes straight to camera.
  const [phase, setPhase] = useState(mode === 'checkin' ? 'classes' : 'live'); // classes | live | preview | submitting | saved-offline | denied
  const [photo, setPhoto] = useState(null);
  const [capturedAt, setCapturedAt] = useState(null);
  const [facingMode, setFacingMode] = useState('environment'); // back camera by default
  const [classesToday, setClassesToday] = useState(null); // mentor-reported class count (check-in only)
  const [savedItem, setSavedItem] = useState(null);
  const [error, setError] = useState('');
  // Upload fallback (phase 'upload'): the mentor missed the live photo and picks
  // it from their phone gallery, entering the time they actually checked in/out.
  const [uploadTime, setUploadTime] = useState(''); // HH:mm (24h) the mentor enters
  const [uploading, setUploading] = useState(false);

  const endpoint = mode === 'checkin' ? '/api/checkin' : '/api/checkout';
  const title = mode === 'checkin' ? 'Check-in photo' : 'Check-out photo';
  const confirmLabel = mode === 'checkin' ? 'Confirm check-in' : 'Confirm check-out';
  const bannerKey = mode === 'checkin' ? 'checkin' : 'checkout';

  function stopStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  useEffect(() => {
    if (phase !== 'live') return;
    let cancelled = false;
    async function start() {
      try {
        // Ask for a high-resolution stream (up to 1080p) so captures are sharp;
        // `ideal` lets the device fall back gracefully if it can't hit it.
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      } catch {
        if (!cancelled) setPhase('denied');
      }
    }
    start();
    return () => { cancelled = true; stopStream(); };
  }, [phase, facingMode]);

  function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    // Capture at up to 1600px on the longest side, JPEG quality 0.85 — sharp
    // enough to read a board, about half the file size of a full-res frame, so
    // check-in uploads fast and the home thumbnail loads quickly.
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const cw = Math.round(video.videoWidth * scale);
    const ch = Math.round(video.videoHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (facingMode === 'user') { ctx.translate(cw, 0); ctx.scale(-1, 1); } // mirror selfies only
    ctx.drawImage(video, 0, 0, cw, ch);
    setPhoto(canvas.toDataURL('image/jpeg', 0.85));
    setCapturedAt(new Date());
    stopStream();
    setPhase('preview');
  }

  function retakePhoto() {
    setPhoto(null); setCapturedAt(null); setError(''); setPhase('live');
  }

  async function attemptUpload(item) {
    const controller = new AbortController();
    const to = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo: item.photo, capturedAt: { date: item.date, time: item.time }, classes: item.classes, method: item.method }),
        signal: controller.signal,
      });
      clearTimeout(to);
      if (res.ok) return { ok: true };
      let data = {}; try { data = await res.json(); } catch {}
      return { ok: false, status: res.status, error: data.error };
    } catch {
      clearTimeout(to);
      return { ok: false, network: true };
    }
  }

  // Save to the phone first, then try to upload.
  async function confirm() {
    const cap = capturedAt || new Date();
    const parts = istParts(cap);
    const item = { id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, type: mode, photo, date: parts.date, time: parts.time, createdAt: Date.now(), classes: mode === 'checkin' ? classesToday : undefined };
    try { await addCapture(item); } catch {} // saved on device before we even try the network
    await uploadFlow(item);
  }

  async function uploadFlow(item) {
    setPhase('submitting'); setError('');
    const r = await attemptUpload(item);
    if (r.ok) {
      await removeCapture(item.id).catch(() => {});
      router.push(`/?banner=${bannerKey}`); router.refresh();
      return;
    }
    // Already recorded / can't be completed → nothing to retry; go home.
    if (r.status === 409 || /already|duplicate|no check-in/i.test(r.error || '')) {
      await removeCapture(item.id).catch(() => {});
      router.push('/'); router.refresh();
      return;
    }
    // Network or server hiccup → it's safe on the phone; offer retry.
    setSavedItem(item);
    setPhase('saved-offline');
  }

  // ── UPLOAD FALLBACK ──
  // Open the upload screen. Default the time to "now" (IST) but let the mentor
  // correct it to when they actually checked in/out.
  function openUpload() {
    stopStream();
    setPhoto(null); setError('');
    setUploadTime(istParts(new Date()).time);
    setPhase('upload');
  }

  // Re-encode a gallery photo the same way a live capture is (≤1600px, JPEG 0.85)
  // so uploads stay small and the home thumbnail loads quickly.
  function compressFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const cw = Math.round(img.width * scale);
        const ch = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('read')); };
      img.src = url;
    });
  }

  async function onFilePicked(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setError('');
    try { setPhoto(await compressFile(file)); }
    catch { setError('That image couldn’t be read. Please pick another photo.'); }
  }

  async function confirmUpload() {
    if (!photo || uploading) return;
    setUploading(true); setError('');
    const parts = istParts(new Date());
    const time = uploadTime || parts.time;
    const item = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
      type: mode, photo, date: parts.date, time, createdAt: Date.now(),
      classes: mode === 'checkin' ? classesToday : undefined,
      method: 'uploaded',
    };
    try { await addCapture(item); } catch {} // held on the phone first
    const r = await attemptUpload(item);
    if (r.ok) {
      await removeCapture(item.id).catch(() => {});
      router.push(`/?banner=${bannerKey}`); router.refresh();
      return;
    }
    if (r.status === 409 || /already|duplicate|no check-in/i.test(r.error || '')) {
      await removeCapture(item.id).catch(() => {});
      router.push('/'); router.refresh();
      return;
    }
    // Network/server hiccup → keep it on the phone and offer retry.
    setUploading(false);
    setSavedItem(item);
    setPhase('saved-offline');
  }

  // ── CLASS COUNT (check-in only, before the camera) ──
  if (phase === 'classes') {
    const options = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    return (
      <div className="screen-fit bg-canvas flex flex-col max-w-[480px] mx-auto px-5 overflow-y-auto">
        <div className="shrink-0 flex items-center justify-between pt-5 pb-3">
          <Link href="/" className="text-[15px] text-text-secondary">Cancel</Link>
          <div className="text-[16px] font-semibold">Check-in</div>
          <div className="w-[52px]" />
        </div>
        <div className="my-auto w-full py-2">
          <div className="bg-surface rounded-2xl shadow-card p-6">
            <div className="text-[22px] font-bold tracking-[-0.015em] mb-1.5">How many classes today?</div>
            <p className="text-[14px] text-text-secondary leading-[1.5] mb-4">
              Enter the number of classes you’re teaching today — this sets your teaching hours for the day.
            </p>
            <div className="flex items-start gap-2.5 bg-leave-bg border border-leave-border rounded-xl p-3.5 mb-5">
              <span className="text-leave-dot text-[16px] leading-none mt-0.5">⚠</span>
              <span className="text-[13px] text-leave-body leading-[1.45]">
                Please check your updated <b>{universityCode ? `${universityCode} timetable` : 'timetable'}</b> before entering here.
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2.5 mb-6">
              {options.map((n) => (
                <button
                  key={n}
                  onClick={() => setClassesToday(n)}
                  className={`h-[52px] rounded-xl text-[18px] font-bold border transition ${
                    classesToday === n
                      ? 'bg-accent text-white border-accent shadow-button-orange'
                      : 'bg-white text-text-primary border-border'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                if (classesToday == null) return;
                // If the mentor's count differs from their timetable, confirm first.
                if (expectedClasses != null && classesToday !== expectedClasses) setPhase('confirm-classes');
                else setPhase('live');
              }}
              disabled={classesToday == null}
              className="w-full h-[58px] rounded-2xl bg-accent text-white font-semibold text-[16px] shadow-button-orange disabled:opacity-40 disabled:shadow-none"
            >
              {classesToday == null
                ? 'Select the number of classes'
                : `Continue to check-in (${classesToday} ${classesToday === 1 ? 'class' : 'classes'})`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── CONFIRM CHANGED SCHEDULE (check-in count differs from the timetable) ──
  if (phase === 'confirm-classes') {
    return (
      <div className="screen-fit bg-canvas flex flex-col max-w-[480px] mx-auto px-5 overflow-y-auto">
        <div className="shrink-0 flex items-center justify-between pt-5 pb-3">
          <button onClick={() => setPhase('classes')} className="text-[15px] text-text-secondary">Back</button>
          <div className="text-[16px] font-semibold">Check-in</div>
          <div className="w-[52px]" />
        </div>
        <div className="my-auto w-full py-2">
          <div className="bg-surface rounded-2xl shadow-card p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-leave-bg text-leave-fg flex items-center justify-center mx-auto mb-4 text-[24px] font-bold">?</div>
            <div className="text-[20px] font-bold tracking-[-0.015em] mb-2">Has your schedule changed?</div>
            <p className="text-[14px] text-text-secondary leading-[1.55] mb-5">
              Your {universityCode ? `${universityCode} ` : ''}timetable has <b>{expectedClasses} {expectedClasses === 1 ? 'class' : 'classes'}</b> for today,
              but you selected <b>{classesToday} {classesToday === 1 ? 'class' : 'classes'}</b>.
            </p>
            <button onClick={() => setPhase('live')}
              className="w-full h-[56px] rounded-2xl bg-accent text-white font-semibold text-[16px] shadow-button-orange mb-3">
              Yes, it changed — use {classesToday}
            </button>
            <button onClick={() => setPhase('classes')}
              className="w-full h-[52px] rounded-2xl border border-border bg-white font-medium text-[15px]">
              No, let me fix it
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── UPLOAD A PHOTO INSTEAD (fallback when the live photo was missed) ──
  if (phase === 'upload') {
    const isIn = mode === 'checkin';
    return (
      <div className="screen-fit bg-canvas flex flex-col max-w-[480px] mx-auto px-5 overflow-y-auto">
        <div className="shrink-0 flex items-center justify-between pt-5 pb-3">
          <button onClick={() => setPhase('live')} className="text-[15px] text-text-secondary">Back</button>
          <div className="text-[16px] font-semibold">{isIn ? 'Check-in' : 'Check-out'} · upload</div>
          <div className="w-[52px]" />
        </div>
        <div className="my-auto w-full py-2">
          <div className="bg-surface rounded-2xl shadow-card p-6">
            <div className="text-[20px] font-bold tracking-[-0.015em] mb-1.5">Upload your {isIn ? 'check-in' : 'check-out'} photo</div>
            <p className="text-[13.5px] text-text-secondary leading-[1.5] mb-4">
              Use this only if you couldn’t take a live photo. Pick the photo from your phone, then enter the time you actually {isIn ? 'checked in' : 'checked out'} today.
            </p>

            {photo ? (
              <div className="relative rounded-2xl overflow-hidden bg-camera-bg mb-4" style={{ aspectRatio: '4 / 3' }}>
                <img src={photo} alt="Selected" className="w-full h-full object-cover" />
                <button onClick={() => setPhoto(null)} className="absolute top-2 right-2 bg-black/55 text-white text-[12px] px-2.5 py-1 rounded-full">Change</button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-border rounded-2xl py-8 mb-4 cursor-pointer">
                <span className="text-[26px]">🖼️</span>
                <span className="text-[14px] font-medium text-text-primary">Choose photo from your phone</span>
                <span className="text-[12px] text-text-secondary">Opens your gallery</span>
                <input type="file" accept="image/*" className="hidden" onChange={onFilePicked} />
              </label>
            )}

            <label className="block text-[13px] font-semibold mb-1.5">Time you {isIn ? 'checked in' : 'checked out'} (today)</label>
            <input type="time" value={uploadTime} onChange={(e) => setUploadTime(e.target.value)}
              className="w-full h-[50px] rounded-xl border border-border px-4 text-[16px] bg-white mb-4" />

            {isIn && (
              <div className="flex items-center justify-between bg-canvas rounded-xl px-4 py-3 mb-4">
                <span className="text-[13.5px] text-text-secondary">Classes today</span>
                <span className="text-[15px] font-semibold">{classesToday != null ? classesToday : '—'}</span>
              </div>
            )}

            <div className="flex items-start gap-2 bg-leave-bg border border-leave-border rounded-xl p-3 mb-4">
              <span className="text-leave-dot text-[14px] leading-none mt-0.5">ⓘ</span>
              <span className="text-[12px] text-leave-body leading-[1.45]">Uploaded photos are flagged for the ops team to review. A live photo is always preferred.</span>
            </div>

            {error && <div className="text-[13px] text-flagged-fg mb-3">{error}</div>}

            <button onClick={confirmUpload} disabled={!photo || uploading}
              className="w-full h-[56px] rounded-2xl bg-accent text-white font-semibold text-[16px] shadow-button-orange disabled:opacity-40 disabled:shadow-none">
              {uploading ? 'Uploading…' : `Upload ${isIn ? 'check-in' : 'check-out'}`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── DENIED ──
  if (phase === 'denied') {
    return (
      <div className="screen-fit bg-canvas flex items-center justify-center px-5 py-6 overflow-y-auto">
        <div className="w-full max-w-[400px] bg-surface rounded-2xl shadow-card p-6">
          <div className="w-11 h-11 rounded-full bg-flagged-bg flex items-center justify-center text-flagged-fg text-[20px] font-bold mb-4">!</div>
          <div className="text-[20px] font-bold tracking-[-0.015em] mb-2">Camera access is blocked</div>
          <p className="text-[15px] leading-[1.55] text-text-secondary mb-4">This app needs the camera to take your {mode === 'checkin' ? 'check-in' : 'check-out'} photo.</p>
          <div className="bg-canvas rounded-xl p-3.5 text-[13px] font-mono text-text-secondary mb-5">Settings → Site settings → Camera → Allow</div>
          <button onClick={() => setPhase('live')} className="w-full h-[58px] rounded-2xl bg-accent text-white font-semibold text-[16px] shadow-button-orange mb-3">Try again</button>
          <button onClick={openUpload} className="w-full h-[54px] rounded-2xl border border-border bg-white font-medium text-[15px] mb-2.5">Upload a photo instead</button>
          <Link href="/" className="block text-center w-full h-[50px] leading-[50px] text-[14px] text-text-secondary">Go to home</Link>
        </div>
      </div>
    );
  }

  // ── SAVED OFFLINE (retry popup) ──
  if (phase === 'saved-offline') {
    return (
      <div className="screen-fit bg-canvas flex items-center justify-center px-5 py-6 overflow-y-auto">
        <div className="w-full max-w-[400px] bg-surface rounded-2xl shadow-card p-6 text-center">
          <div className="w-12 h-12 rounded-full bg-leave-bg flex items-center justify-center text-leave-fg mx-auto mb-4 text-[22px]">⟳</div>
          <div className="text-[20px] font-bold tracking-[-0.015em] mb-2">Couldn’t upload yet</div>
          <p className="text-[15px] leading-[1.55] text-text-secondary mb-5">
            No problem — your photo is <b>saved on your phone</b> and will upload automatically when you’re back online. You can also try again now.
          </p>
          <button onClick={() => uploadFlow(savedItem)} className="w-full h-[56px] rounded-2xl bg-accent text-white font-semibold text-[16px] shadow-button-orange mb-3">Try again now</button>
          <button onClick={() => { router.push('/'); router.refresh(); }} className="w-full h-[52px] rounded-2xl border border-border font-medium text-[15px]">Go to home</button>
        </div>
      </div>
    );
  }

  // ── PREVIEW / SUBMITTING ──
  if (phase === 'preview' || phase === 'submitting') {
    const busy = phase === 'submitting';
    return (
      <div className="screen-fit bg-canvas flex flex-col max-w-[480px] mx-auto px-5 pt-5 overflow-hidden" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
        <div className="shrink-0 text-center text-[16px] font-semibold mb-3">Confirm {mode === 'checkin' ? 'check-in' : 'check-out'}</div>
        <div className="flex-1 min-h-0 relative rounded-3xl overflow-hidden bg-camera-bg mb-3">
          <img src={photo} alt="Captured" className="w-full h-full object-cover" />
          <div className="absolute left-3 bottom-3 bg-black/45 text-white text-[12px] font-mono px-2.5 py-1 rounded-full">{fmtMeta(capturedAt, universityCode)}</div>
        </div>
        <div className="shrink-0">
          <div className="bg-surface rounded-2xl shadow-card px-4 py-1.5 mb-3">
            <Row label="Captured at" value={fmtTime(capturedAt)} />
            <Row label="Date" value={fmtDate(capturedAt)} />
            {mode === 'checkin' && <Row label="Classes today" value={String(classesToday)} />}
            <Row label="University" value={universityCode} last />
          </div>
          {error && <div className="text-[13px] text-flagged-fg mb-2">{error}</div>}
          <button onClick={confirm} disabled={busy} className="w-full h-[56px] rounded-2xl bg-accent text-white font-semibold text-[17px] shadow-button-orange mb-2.5 disabled:opacity-70">
            {busy ? 'Uploading…' : confirmLabel}
          </button>
          {!busy && <button onClick={retakePhoto} className="w-full h-[50px] rounded-2xl border border-border bg-white font-medium text-[15px]">Retake photo</button>}
          {busy && <div className="text-center text-[13px] text-text-secondary">Saved on your phone — sending to the server…</div>}
        </div>
      </div>
    );
  }

  // ── LIVE ──
  return (
    <div className="screen-fit bg-camera-bg flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center justify-between px-4 pt-4 pb-2">
        <Link href="/" className="text-white text-[16px] font-medium">Cancel</Link>
        <div className="text-white text-[16px] font-semibold">{title}</div>
        <div className="w-[52px]" />
      </div>
      <div className="flex-1 min-h-0 mx-4 mb-3 rounded-3xl overflow-hidden relative bg-black">
        <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover"
          style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }} />
        {/* Framing guide — a rounded rectangle, since mentors photograph the attendance board */}
        <div className="absolute border-2 border-dashed rounded-2xl pointer-events-none"
          style={{ inset: '14% 10%', borderColor: 'rgba(255,255,255,.45)' }} />
        <div className="absolute left-3 bottom-3 bg-black/45 text-white text-[12px] font-mono px-2.5 py-1 rounded-full">{fmtMeta(new Date(), universityCode)}</div>
      </div>
      <div className="shrink-0 flex flex-col items-center px-4 pt-1" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
        <div className="text-white/70 text-[13px] mb-2.5 text-center">Line up the attendance board in the frame, then tap to capture.</div>
        <button onClick={capture} className="w-[76px] h-[76px] rounded-full flex items-center justify-center shrink-0" style={{ boxShadow: '0 0 0 4px rgba(255,255,255,.35)' }}>
          <span className="w-[60px] h-[60px] rounded-full bg-accent" style={{ boxShadow: '0 0 24px rgba(242,135,31,.5)' }} />
        </button>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 mt-2.5">
          <button onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))} className="text-white/80 text-[14px]">
            Switch camera ({facingMode === 'user' ? 'front' : 'back'})
          </button>
          <span className="text-white/25 text-[14px]">·</span>
          <button onClick={openUpload} className="text-white/80 text-[14px]">Upload a photo instead</button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, last }) {
  return (
    <div className={`flex items-center justify-between py-2.5 ${last ? '' : 'border-b border-border-soft'}`}>
      <span className="text-[15px] text-text-secondary">{label}</span>
      <span className="text-[15px] font-semibold">{value}</span>
    </div>
  );
}
function fmtTime(d) { return d ? d.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase() : ''; }
function fmtDate(d) { return d ? d.toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
function fmtMeta(d, code) { return `${fmtDate(d)} · ${fmtTime(d)} · ${code || ''}`; }
