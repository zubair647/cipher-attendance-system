'use client';
import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

const LS_IOS_DISMISSED = 'cipher_ios_hint_dismissed';

// Handles installing the app to the home screen (Android prompt + iOS hint).
// Push notifications were removed, so this no longer touches Notification/Push.
export default function PwaManager() {
  const [installEvent, setInstallEvent] = useState(null);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    // Register the service worker (needed for install + offline shell). Best-effort.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    // Android/Chrome: capture the install prompt.
    const onBip = (e) => { e.preventDefault(); setInstallEvent(e); };
    window.addEventListener('beforeinstallprompt', onBip);

    // iOS Safari: no programmatic install — show a one-line hint if not installed.
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    let iosDismissed = false;
    try { iosDismissed = localStorage.getItem(LS_IOS_DISMISSED) === '1'; } catch {}
    if (isIos && !isStandalone && !iosDismissed) setShowIosHint(true);

    return () => window.removeEventListener('beforeinstallprompt', onBip);
  }, []);

  function dismissIos() {
    try { localStorage.setItem(LS_IOS_DISMISSED, '1'); } catch {}
    setShowIosHint(false);
  }

  async function doInstall() {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch {}
    setInstallEvent(null);
  }

  if (!showIosHint && !installEvent) return null;

  return (
    <div className="flex flex-col gap-2.5 mb-1">
      {installEvent && (
        <button onClick={doInstall}
          className="rounded-2xl border border-border bg-surface p-3.5 flex items-center gap-3 text-left">
          <span className="w-8 h-8 rounded-full bg-canvas text-text-primary flex items-center justify-center shrink-0">
            <Download size={16} />
          </span>
          <div className="flex-1">
            <div className="text-[14px] font-semibold">Install the app</div>
            <div className="text-[13px] text-text-secondary mt-0.5">Add CSAS to your home screen for one-tap check-in.</div>
          </div>
        </button>
      )}

      {showIosHint && (
        <div className="rounded-2xl border border-border bg-surface p-3.5 flex items-start gap-3">
          <span className="w-8 h-8 rounded-full bg-canvas text-text-primary flex items-center justify-center shrink-0">
            <Download size={16} />
          </span>
          <div className="flex-1 text-[13px] text-text-secondary">
            <span className="font-semibold text-text-primary">Install this app:</span> tap the Share button, then “Add to Home Screen.”
          </div>
          <button onClick={dismissIos} className="text-text-tertiary"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
