"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface TownMenuOption {
  value: string;
  label: string;
  count?: number;
}

interface TownMenuProps {
  /** Label shown on the trigger pill when nothing in this menu is selected. */
  placeholder: string;
  /** Currently selected town value, or null when inactive. */
  value: string | null;
  /** Available towns to choose from. */
  options: TownMenuOption[];
  /** Optional "clear / all" choice at the top of the list. */
  allLabel?: string;
  /** Accessible label for the trigger and listbox. */
  ariaLabel: string;
  /** Align the floating panel to the left or right edge of the trigger. */
  align?: "left" | "right";
  onChange: (value: string | null) => void;
}

export default function TownMenu({
  placeholder,
  value,
  options,
  allLabel = "All towns",
  ariaLabel,
  align = "right",
  onChange,
}: TownMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (options.length === 0) return null;

  const activeOption = value
    ? options.find((option) => option.value.toLowerCase() === value.toLowerCase())
    : undefined;
  const triggerLabel = activeOption?.label ?? (value ?? placeholder);
  const isActive = Boolean(value);

  function select(next: string | null) {
    setOpen(false);
    onChange(next);
  }

  return (
    <div className={`town-menu town-menu--${align}`} ref={rootRef}>
      <button
        type="button"
        className="town-menu__trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-pressed={isActive}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{triggerLabel}</span>
        <svg
          className={`town-menu__chevron${open ? " town-menu__chevron--open" : ""}`}
          viewBox="0 0 12 12"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          className="town-menu__panel"
          role="listbox"
          aria-label={ariaLabel}
        >
          <button
            type="button"
            role="option"
            aria-selected={!isActive}
            className="town-menu__option"
            onClick={() => select(null)}
          >
            <span className="town-menu__option-label">{allLabel}</span>
            {!isActive && (
              <svg className="town-menu__check" viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 7.5 5.5 10.5 11.5 3.5" />
              </svg>
            )}
          </button>
          <div className="town-menu__divider" role="separator" />
          {options.map((option) => {
            const selected = Boolean(value && option.value.toLowerCase() === value.toLowerCase());
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                className="town-menu__option"
                onClick={() => select(selected ? null : option.value)}
              >
                <span className="town-menu__option-label">{option.label}</span>
                <span className="town-menu__option-meta">
                  {typeof option.count === "number" && (
                    <span className="town-menu__count">{option.count}</span>
                  )}
                  {selected && (
                    <svg className="town-menu__check" viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 7.5 5.5 10.5 11.5 3.5" />
                    </svg>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
