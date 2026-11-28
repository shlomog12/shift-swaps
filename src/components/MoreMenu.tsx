import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreIcon } from './Icons';

export interface MoreMenuItem {
  label: ReactNode;
  onClick: () => void;
  danger?: boolean;
  /** For a choice among options: shown with ✓ when on. */
  checked?: boolean;
}

/** A small "⋯" button that opens a short list of actions; closes on a choice, outside tap or Escape. */
export function MoreMenu({ label, items, highlighted }: { label: string; items: MoreMenuItem[]; highlighted?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="toolbar-menu" ref={ref}>
      <button
        type="button"
        className={highlighted ? 'icon selected' : 'icon'}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MoreIcon />
      </button>
      {open && (
        <div className="menu-popover" role="menu">
          {items.map((item, i) => (
            <button
              key={i}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              className={item.danger ? 'danger-text' : undefined}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.checked ? '✓ ' : ''}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
