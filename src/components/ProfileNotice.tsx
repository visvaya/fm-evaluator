import { X } from 'lucide-react';
import { useState } from 'react';

import {
  getProfileNoticeKey,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';
import { useUiText } from '@/hooks/useUiText';

const DISMISSED_KEY = 'fm-evaluator-profile-notice-dismissed';

function wasDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Says what a reduced runtime profile limits, until it is dismissed for the session. */
export function ProfileNotice() {
  const t = useUiText();
  const report = useDiagnosticsStore((state) => state.profileReport);
  const [dismissed, setDismissed] = useState(wasDismissed);
  const noticeKey = report ? getProfileNoticeKey(report) : null;

  if (dismissed || noticeKey === null) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, 'true');
    } catch {
      // Without storage the notice stays hidden until the next reload.
    }
  };

  return (
    <output id="profile-notice" className="block px-6 pt-4">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/80 px-4 py-3 text-sm text-text-primary">
        <span>{t(noticeKey)}</span>
        <button
          type="button"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border text-text-secondary transition hover:bg-surface hover:text-text-primary"
          aria-label={t('profile_notice_dismiss')}
          title={t('profile_notice_dismiss')}
          onClick={dismiss}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </output>
  );
}
