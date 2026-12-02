import type { KeyboardEvent, PointerEvent } from 'react';

export interface DividerProps {
  readonly label: string;
  /** Orientation of the line: a vertical one changes widths. */
  readonly orientation: 'vertical' | 'horizontal';
  /** Percent of the parent taken by the part before the divider. */
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}

const STEP = 2;

export function Divider({ label, orientation, value, min, max, onChange }: DividerProps) {
  const vertical = orientation === 'vertical';
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) set(value - STEP);
    else if (event.key === (vertical ? 'ArrowRight' : 'ArrowDown')) set(value + STEP);
    else if (event.key === 'Home') set(min);
    else if (event.key === 'End') set(max);
    else return;
    event.preventDefault();
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    // Stops text selection, so focus has to be set by hand.
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    const share = vertical
      ? (event.clientX - box.left) / box.width
      : (event.clientY - box.top) / box.height;
    if (Number.isFinite(share)) set(share * 100);
  }

  return (
    <div
      role="separator"
      className="divider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    />
  );
}
