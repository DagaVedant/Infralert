import { useLayoutEffect, useRef } from 'react';
import { play } from '../lib/motion';

type Option = { value: string; label: string };

type SegmentedProps = {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  label: string;
};

export function Segmented({ options, value, onChange, label }: SegmentedProps) {
  const group = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLElement | null>(null);

  // the marker slides over from the option it was on
  useLayoutEffect(() => {
    const now = group.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? null;
    const from = last.current;
    last.current = now;
    if (!now || !from || now === from || !from.isConnected || now.offsetTop !== from.offsetTop) return;
    play(
      now,
      { translate: [`${from.offsetLeft - now.offsetLeft}px`, '0px'], width: [`${from.offsetWidth}px`, `${now.offsetWidth}px`] },
      { duration: 240, pseudoElement: '::before' },
    );
  }, [value]);

  return (
    <div ref={group} className="segmented" role="tablist" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="segmented__btn"
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
