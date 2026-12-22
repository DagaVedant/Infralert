import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { play } from '../lib/motion';

type DialogProps = {
  className: string;
  /** Closes without doing anything, also used for Escape. */
  onClose: () => void;
  children: ReactNode;
  labelledBy?: string;
  label?: string;
  /** An alertdialog sits inside the page, so Tab can leave it. */
  role?: 'dialog' | 'alertdialog';
};

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';

/** Takes the keyboard focus while it is open, closes on Escape and gives the focus back after. */
export function Dialog({ className, onClose, children, labelledBy, label, role = 'dialog' }: DialogProps) {
  const box = useRef<HTMLDivElement>(null);

  // read before a child with autoFocus can take it
  const opener = useRef(document.activeElement);

  useEffect(() => {
    const before = opener.current;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  // a closed sheet goes back on the page, out of reach, for as long as it takes to slide away
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || role !== 'dialog') return;
    return () =>
      queueMicrotask(() => {
        if (node.isConnected) return;
        const panel = node.firstElementChild;
        const slide = panel && play(panel, { translate: ['0 0', '0 100%'] }, { duration: 200, fill: 'forwards' });
        if (!slide) return;
        node.inert = true;
        node.style.pointerEvents = 'none';
        document.body.append(node);
        play(node, { backgroundColor: [getComputedStyle(node).backgroundColor, 'transparent'] }, { duration: 200, fill: 'forwards' });
        slide.onfinish = () => node.remove();
      });
  }, [role]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || role !== 'dialog') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items.at(-1);
    const at = document.activeElement;
    if (event.shiftKey && (at === first || at === event.currentTarget)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div
      ref={box}
      className={className}
      role={role}
      aria-modal={role === 'dialog' || undefined}
      aria-labelledby={labelledBy}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
