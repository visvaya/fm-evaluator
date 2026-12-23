// Phase 5D: Generic modal helpers (reusable beyond LDC)
// Extracted from main.js L9067-9120
import { escapeHtmlAttribute } from '../utils/escapeHtmlAttribute';

export function showAlertModal(title: string, message: string, onClose?: () => void): void {
  const modal = showModal(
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
                    OK
                </button>
            `
  );

  document.querySelector('#modal-ok-btn').addEventListener('click', () => {
    modal.remove();
    if (onClose) onClose();
  });
}

export interface ModalChoice {
  id: string;
  isPrimary?: boolean;
  label: string;
  onSelect?: () => void;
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
  const modal = showModal(
    title,
    `
                <p class="text-sm leading-6 text-text-secondary">${escapeHtmlAttribute(message)}</p>
            `,
    buttons
  );
  let isSettled = false;
  const settle = (onSelect?: () => void) => {
    if (isSettled) {
      return;
    }

    isSettled = true;
    modal.remove();
    onSelect?.();
  };

  choices.forEach((choice) => {
    modal.querySelector(`#${choice.id}`)?.addEventListener('click', () => {
      settle(choice.onSelect);
    });
  });

  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      settle(onDismiss);
    }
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
      { id: 'modal-cancel-btn', label: 'Anuluj', onSelect: onCancel },
      { id: 'modal-confirm-btn', isPrimary: true, label: 'OK', onSelect: onConfirm }
    ],
    onCancel
  );
}

export function showConfirmModalAsync(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    showConfirmModal(
      title,
      message,
      () => resolve(true),
      () => resolve(false)
    );
  });
}

/**
 * Creates a lightweight confirm/alert modal aligned with the current React UI shell.
 * Clicking outside the panel closes (removes) the modal.
 */
export function showModal(title: string, content: string, buttons: string): HTMLDivElement {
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

  // Close on outside click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.remove();
    }
  });

  return modal;
}
