import { X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

import { useUiText } from '@/hooks/useUiText';

interface DismissibleNoticeProps {
  children: ReactNode;
  id: string;
  storageKey: string;
}

function wasDismissed(storageKey: string): boolean {
  try {
    return sessionStorage.getItem(storageKey) === 'true';
  } catch {
    return false;
  }
}

/** A notice that stays dismissed for the session. */
export function DismissibleNotice({ children, id, storageKey }: DismissibleNoticeProps) {
  const t = useUiText();
  const textId = useId();
  const [dismissed, setDismissed] = useState(() => wasDismissed(storageKey));

  const dismiss = (button: HTMLButtonElement) => {
    // The button is about to go; without this, focus falls back to the body.
    button.closest('main')?.focus();
    setDismissed(true);
    try {
      sessionStorage.setItem(storageKey, 'true');
    } catch {
      // Without storage the notice stays hidden until the next reload.
    }
  };

  // The live region stays mounted: only text added to an existing region is announced. Text
  // that is there from the first render is read in the normal order of the page instead.
  return (
    <output id={id} className="block">
      {dismissed || children === null || children === undefined ? null : (
        <div className="mx-6 mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/80 px-4 py-3 text-sm text-text-primary">
          <span id={textId}>{children}</span>
          <button
            type="button"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border text-text-secondary transition hover:bg-surface hover:text-text-primary"
            aria-label={t('profile_notice_dismiss')}
            aria-describedby={textId}
            title={t('profile_notice_dismiss')}
            onClick={(event) => dismiss(event.currentTarget)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </output>
  );
}
