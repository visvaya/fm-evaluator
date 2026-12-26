import { t } from '@/i18n';
import { onBackdropClick } from '@/utils/backdrop';

// Phase 5D: Generic modal helpers (reusable beyond LDC)
// Extracted from main.js L9067-9120
import { escapeHtmlAttribute } from '../utils/escapeHtmlAttribute';

import { createFocusTrap } from './focusTrap';

export function showAlertModal(title: string, message: string, onClose?: () => void): void {
  const { close, element } = showModal(
    title,
    `
                <p class="text-sm leading-6 text-text-secondary">${escapeHtmlAttribute(message)}</p>
            `,
    `
                <button
                    id="modal-ok-btn"
                    class="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover"
                    type="button"
                >
                    ${escapeHtmlAttribute(t('ldc_dialog_ok'))}
                </button>
            `
  );

  element.querySelector('#modal-ok-btn')?.addEventListener('click', () => {
    close();
    onClose?.();
  });
}

export interface ModalChoice {
  id: string;
  isPrimary?: boolean;
  label: string;
  onSelect?: (() => void) | undefined;
}

/** A dialog with one button per choice; clicking outside it is `onDismiss`. */
export function showChoiceModal(
  title: string,
  message: string,
  choices: ModalChoice[],
  onDismiss?: () => void
): void {
  const buttons = choices
    .map(
      (choice) => `
                <button
                    id="${choice.id}"
                    class="rounded-xl px-4 py-2 text-xs font-semibold transition ${
                      choice.isPrimary
                        ? 'bg-accent text-white hover:bg-accent-hover'
                        : 'border border-border text-text-primary hover:bg-surface'
                    }"
                    type="button"
                >
                    ${escapeHtmlAttribute(choice.label)}
                </button>
            `
    )
    .join('');
  const { close, element } = showModal(
    title,
    `
                <p class="text-sm leading-6 text-text-secondary">${escapeHtmlAttribute(message)}</p>
            `,
    buttons,
    onDismiss
  );

  choices.forEach((choice) => {
    element.querySelector(`#${choice.id}`)?.addEventListener('click', () => {
      close();
      choice.onSelect?.();
    });
  });
}

export function showConfirmModal(
  title: string,
  message: string,
  onConfirm?: () => void,
  onCancel?: () => void
): void {
  showChoiceModal(
    title,
    message,
    [
      { id: 'modal-cancel-btn', label: t('ldc_dialog_cancel'), onSelect: onCancel },
      { id: 'modal-confirm-btn', isPrimary: true, label: t('ldc_dialog_ok'), onSelect: onConfirm }
    ],
    onCancel
  );
}

/** Confirming is true, cancelling is false, leaving the dialog any other way is null. */
export function showQuestionModalAsync(title: string, message: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    showChoiceModal(
      title,
      message,
      [
        { id: 'modal-cancel-btn', label: t('ldc_dialog_cancel'), onSelect: () => resolve(false) },
        {
          id: 'modal-confirm-btn',
          isPrimary: true,
          label: t('ldc_dialog_ok'),
          onSelect: () => resolve(true)
        }
      ],
      () => resolve(null)
    );
  });
}

export async function showConfirmModalAsync(title: string, message: string): Promise<boolean> {
  return (await showQuestionModalAsync(title, message)) === true;
}

/**
 * Creates a lightweight confirm/alert modal aligned with the current React UI shell.
 * Clicking outside the panel or pressing Escape closes the modal and calls `onDismiss`.
 */
export function showModal(
  title: string,
  content: string,
  buttons: string,
  onDismiss?: () => void
): { close: () => void; element: HTMLDivElement } {
  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[160] flex items-center justify-center bg-background/70 px-4';
  modal.innerHTML = `
                <div
                    class="w-full max-w-lg rounded-2xl border border-border bg-background shadow-2xl"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="ldc-helper-modal-title"
                >
                    <div class="border-b border-border px-5 py-4">
                        <h3 id="ldc-helper-modal-title" class="text-lg font-semibold text-text-primary">${escapeHtmlAttribute(title)}</h3>
                    </div>
                    <div class="max-h-[60vh] overflow-y-auto px-5 py-4">
                        ${content}
                    </div>
                    <div class="flex justify-end gap-2 border-t border-border px-5 py-4">${buttons}</div>
                </div>
            `;

  document.body.append(modal);

  const panel = modal.querySelector<HTMLElement>('[role="dialog"]') ?? modal;
  const trap = createFocusTrap(panel, { onEscape: () => dismiss() });
  const close = () => {
    trap.deactivate();
    modal.remove();
  };
  const dismiss = () => {
    close();
    onDismiss?.();
  };
  trap.activate();
  onBackdropClick(modal, dismiss);

  return { close, element: modal };
}
