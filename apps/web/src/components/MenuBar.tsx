import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface MenuAction {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

export interface MenuGroup {
  id: string;
  label: string;
  items: MenuAction[];
}

interface MenuBarProps {
  groups: MenuGroup[];
}

export function MenuBar({ groups }: MenuBarProps) {
  const [openMenuIndex, setOpenMenuIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const topButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenuIndex(null);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  useEffect(() => {
    if (openMenuIndex !== null) {
      // Focus first enabled item when opening menu via keyboard
      const first = itemRefs.current.find((el) => el && !el.disabled);
      first?.focus();
    }
  }, [openMenuIndex]);

  const handleTopKeyDown = (idx: number, e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % groups.length;
      topButtonRefs.current[next]?.focus();
      if (openMenuIndex !== null) setOpenMenuIndex(next);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + groups.length) % groups.length;
      topButtonRefs.current[prev]?.focus();
      if (openMenuIndex !== null) setOpenMenuIndex(prev);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpenMenuIndex(idx);
    } else if (e.key === 'Escape') {
      setOpenMenuIndex(null);
    }
  };

  const handleDropdownKeyDown = (groupIdx: number, e: KeyboardEvent<HTMLUListElement>) => {
    const enabledItems = itemRefs.current.filter((el): el is HTMLButtonElement =>
      Boolean(el && !el.disabled),
    );
    const curIndex = enabledItems.findIndex((el) => el === document.activeElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = enabledItems[(curIndex + 1) % enabledItems.length];
      next?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = enabledItems[(curIndex - 1 + enabledItems.length) % enabledItems.length];
      prev?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      enabledItems[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      enabledItems[enabledItems.length - 1]?.focus();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextGroup = (groupIdx + 1) % groups.length;
      setOpenMenuIndex(nextGroup);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevGroup = (groupIdx - 1 + groups.length) % groups.length;
      setOpenMenuIndex(prevGroup);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpenMenuIndex(null);
      topButtonRefs.current[groupIdx]?.focus();
    }
  };

  return (
    <div ref={containerRef} role="navigation" aria-label="主功能表">
      <ul className="menubar" role="menubar">
        {groups.map((group, gIdx) => {
          const isOpen = openMenuIndex === gIdx;
          if (isOpen) {
            itemRefs.current = [];
          }
          let refCounter = 0;

          return (
            <li key={group.id} className="menubar-item" role="none">
              <button
                ref={(el) => {
                  topButtonRefs.current[gIdx] = el;
                }}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                className="menubar-btn"
                onClick={() => setOpenMenuIndex(isOpen ? null : gIdx)}
                onMouseEnter={() => {
                  if (openMenuIndex !== null) setOpenMenuIndex(gIdx);
                }}
                onKeyDown={(e) => handleTopKeyDown(gIdx, e)}
              >
                {group.label}
              </button>

              {isOpen && (
                <ul
                  className="menu-dropdown"
                  role="menu"
                  aria-label={group.label}
                  onKeyDown={(e) => handleDropdownKeyDown(gIdx, e)}
                >
                  {group.items.map((item) => {
                    if (item.separator) {
                      return <li key={item.id} role="separator" className="menu-separator" />;
                    }
                    const slot = refCounter++;
                    return (
                      <li key={item.id} role="none">
                        <button
                          ref={(el) => {
                            itemRefs.current[slot] = el;
                          }}
                          type="button"
                          role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                          aria-checked={item.checked}
                          disabled={item.disabled}
                          className="menu-item-btn"
                          onClick={() => {
                            setOpenMenuIndex(null);
                            item.onSelect?.();
                          }}
                        >
                          <span>
                            {item.checked !== undefined ? (item.checked ? '✓ ' : '　 ') : ''}
                            {item.label}
                          </span>
                          {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
