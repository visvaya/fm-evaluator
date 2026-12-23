// A click lands on the backdrop also when a press inside the panel is dragged out and released
// there, as happens when selecting text. Such a click must not dismiss the dialog.
const pressedInside = new WeakSet<EventTarget>();

interface BackdropEvent {
  currentTarget: EventTarget | null;
  target: EventTarget | null;
}

export function trackBackdropPress({ currentTarget, target }: BackdropEvent): void {
  if (currentTarget === null) {
    return;
  }

  if (target === currentTarget) {
    pressedInside.delete(currentTarget);
  } else {
    pressedInside.add(currentTarget);
  }
}

export function isBackdropClick({ currentTarget, target }: BackdropEvent): boolean {
  return currentTarget !== null && target === currentTarget && !pressedInside.has(currentTarget);
}

export function onBackdropClick(backdrop: Element, dismiss: () => void): void {
  backdrop.addEventListener('pointerdown', trackBackdropPress);
  backdrop.addEventListener('click', (event) => {
    if (isBackdropClick(event)) {
      dismiss();
    }
  });
}
