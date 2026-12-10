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
  /** Optional single-letter Alt+<key> mnemonic (e.g. 'f' for 檔案(F)) */
  accessKey?: string;
  items: MenuAction[];
}

interface MenuBarProps {
  groups: MenuGroup[];
  /** Disable global Alt+F/E/T/O/V/H mnemonics while a modal dialog is open */
  disabled?: boolean;
  onAnnounce?: (msg: string) => void;
  onReturnFocus?: () => void;
}

export function MenuBar({ groups, disabled = false, onAnnounce, onReturnFocus }: MenuBarProps) {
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

  // Global keyboard access: bare Alt tap, Alt+F/E/T/O/V/H mnemonics, and F10 to open menubar (Web / NVDA / JAWS)
  useEffect(() => {
    if (disabled) return;
    let altTapCandidate = false;

    const onWindowKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        altTapCandidate = false;
        return;
      }
      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
        altTapCandidate = true;
        return;
      }
      // Any other key pressed while Alt is held cancels bare-Alt tap
      altTapCandidate = false;

      if (e.key === 'F10' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setOpenMenuIndex(0);
        if (groups[0]) {
          onAnnounce?.(`已開啟${groups[0].label}功能表`);
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const k = e.key.toLowerCase();
        const codeLetter = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : '';
        const matchIdx = groups.findIndex((g) => {
          if (g.accessKey) {
            const ak = g.accessKey.toLowerCase();
            if (ak === k || ak === codeLetter) return true;
          }
          const m = g.label.match(/\(([A-Za-z])\)/);
          if (!m) return false;
          const letter = m[1]!.toLowerCase();
          return letter === k || letter === codeLetter;
        });
        if (matchIdx >= 0) {
          e.preventDefault();
          setOpenMenuIndex(matchIdx);
          onAnnounce?.(`已開啟${groups[matchIdx]!.label}功能表`);
        }
      }
    };

    const onWindowKeyUp = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        altTapCandidate = false;
        return;
      }
      if (e.key === 'Alt' && altTapCandidate && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        altTapCandidate = false;
        e.preventDefault();
        setOpenMenuIndex((prev) => {
          if (prev !== null) {
            onAnnounce?.('已關閉功能表');
            onReturnFocus?.();
            return null;
          }
          if (groups[0]) {
            onAnnounce?.(`已開啟${groups[0].label}功能表`);
          }
          return 0;
        });
      }
    };

    const onWindowBlur = () => {
      altTapCandidate = false;
    };

    window.addEventListener('keydown', onWindowKeyDown);
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [disabled, groups, onAnnounce, onReturnFocus]);

  useEffect(() => {
    if (openMenuIndex !== null) {
      // Defer one tick so the newly mounted dropdown buttons exist in itemRefs
      requestAnimationFrame(() => {
        const first = itemRefs.current.find((el) => el && !el.disabled);
        first?.focus();
      });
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
      onAnnounce?.(`已開啟${groups[idx]?.label ?? ''}功能表`);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpenMenuIndex(null);
      onReturnFocus?.();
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
      onAnnounce?.(`已切換至${groups[nextGroup]?.label ?? ''}功能表`);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevGroup = (groupIdx - 1 + groups.length) % groups.length;
      setOpenMenuIndex(prevGroup);
      onAnnounce?.(`已切換至${groups[prevGroup]?.label ?? ''}功能表`);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpenMenuIndex(null);
      onAnnounce?.('已關閉功能表');
      onReturnFocus?.();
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
