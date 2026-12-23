import { useEffect, useState } from 'react';

import { useUiText } from '@/hooks/useUiText';

const RESTORED_NOTE_MS = 3000;

/** Announces losing and regaining the connection. */
export function NetworkBanner() {
  const t = useUiText();
  const [messageKey, setMessageKey] = useState(() => (navigator.onLine ? null : 'network_offline'));

  useEffect(() => {
    let timer: number | undefined;
    const handleOffline = () => {
      window.clearTimeout(timer);
      setMessageKey('network_offline');
    };
    const handleOnline = () => {
      setMessageKey('network_restored');
      timer = window.setTimeout(() => setMessageKey(null), RESTORED_NOTE_MS);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // The live region stays mounted, so that screen readers notice the text appearing in it.
  return (
    <div
      id="network-banner"
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-1/2 z-[130] -translate-x-1/2"
    >
      {messageKey && (
        <div className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-semibold text-text-primary shadow-lg">
          {t(messageKey)}
        </div>
      )}
    </div>
  );
}
