import { useEffect, useEffectEvent, useState } from 'react';

import { createFocusTrap } from '@/ui/focusTrap';

/**
 * Keeps keyboard focus in a dialog while it is open and hands Escape to it. Returns the dialog
 * element and the ref callback that provides it.
 */
export function useDialogFocusTrap(onEscape: () => void, isOpen = true) {
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const handleEscape = useEffectEvent(onEscape);

  useEffect(() => {
    if (!isOpen || dialog === null) {
      return undefined;
    }

    const trap = createFocusTrap(dialog, { onEscape: () => handleEscape() });
    trap.activate();
    return () => trap.deactivate();
  }, [dialog, isOpen]);

  return [dialog, setDialog] as const;
}
