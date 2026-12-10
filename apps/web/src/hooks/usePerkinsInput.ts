/**
 * Perkins 6-Key Chorded Braille Input Hook (`usePerkinsInput.ts`).
 *
 * Standard Hong Kong / International 6-dot Braille keyboard layout (matching Dimsum Braille IME):
 *  - Left hand:  F = Dot 1 (0x01), D = Dot 2 (0x02), S = Dot 3 (0x04)
 *  - Right hand: J = Dot 4 (0x08), K = Dot 5 (0x10), L = Dot 6 (0x20)
 *  - Spacebar:   Braille blank cell `⠀` (U+2800)
 *
 * Chord commit algorithm:
 *  - Accumulates all dot keys pressed simultaneously into `chordMask`.
 *  - When ALL held Perkins keys in the chord are released, commits the single Unicode Braille
 *    character (`maskToUnicodeBraille(chordMask)`) at the textarea caret.
 *  - Never intercepts modifier shortcuts (`Ctrl`, `Alt`, `Meta`), navigation keys, Enter, or Backspace.
 */

import { useCallback, useRef, type KeyboardEvent } from 'react';
import { BRAILLE_BLANK, isUnicodeBrailleChar, maskToUnicodeBraille } from '@dimsum/core';

export const PERKINS_KEY_TO_BIT: Record<string, number> = {
  KeyF: 0x01, // Dot 1
  KeyD: 0x02, // Dot 2
  KeyS: 0x04, // Dot 3
  KeyJ: 0x08, // Dot 4
  KeyK: 0x10, // Dot 5
  KeyL: 0x20, // Dot 6
};

export interface PerkinsChordState {
  heldCodes: Set<string>;
  chordMask: number;
  spacePressed: boolean;
}

export function createPerkinsState(): PerkinsChordState {
  return {
    heldCodes: new Set<string>(),
    chordMask: 0,
    spacePressed: false,
  };
}

/**
 * Pure state transition for Perkins chorded input (independently unit-testable).
 * Returns `{ handled, committedChar }` where `committedChar` is non-null once the chord completes.
 */
export function processPerkinsKeyDown(
  state: PerkinsChordState,
  code: string,
  hasModifier: boolean,
): { handled: boolean; committedChar: string | null } {
  if (hasModifier) return { handled: false, committedChar: null };

  const bit = PERKINS_KEY_TO_BIT[code];
  if (bit !== undefined) {
    state.heldCodes.add(code);
    state.chordMask |= bit;
    return { handled: true, committedChar: null };
  }

  if (code === 'Space') {
    state.heldCodes.add('Space');
    state.spacePressed = true;
    return { handled: true, committedChar: null };
  }

  return { handled: false, committedChar: null };
}

export function processPerkinsKeyUp(
  state: PerkinsChordState,
  code: string,
): { handled: boolean; committedChar: string | null } {
  if (!state.heldCodes.has(code)) {
    return { handled: false, committedChar: null };
  }

  state.heldCodes.delete(code);

  // Commit once every key in the current chord has been released
  if (state.heldCodes.size === 0) {
    let committed: string | null = null;
    if (state.chordMask !== 0) {
      committed = maskToUnicodeBraille(state.chordMask);
    } else if (state.spacePressed) {
      committed = BRAILLE_BLANK;
    }
    state.chordMask = 0;
    state.spacePressed = false;
    return { handled: true, committedChar: committed };
  }

  return { handled: true, committedChar: null };
}

export function usePerkinsInput(
  enabled: boolean,
  onInsertBrailleChar: (brailleChar: string) => void,
) {
  const stateRef = useRef<PerkinsChordState>(createPerkinsState());

  const resetChord = useCallback(() => {
    stateRef.current.heldCodes.clear();
    stateRef.current.chordMask = 0;
    stateRef.current.spacePressed = false;
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!enabled) return;
      const hasModifier = e.ctrlKey || e.altKey || e.metaKey;
      const res = processPerkinsKeyDown(stateRef.current, e.code, hasModifier);
      if (res.handled) {
        e.preventDefault();
        return;
      }
      // Block stray non-Perkins printable keys (e.g. slipped fingers on G/H/A/;) while Perkins mode is on,
      // while keeping Backspace, Delete, Enter, arrows, modifier shortcuts, and Unicode Braille untouched.
      if (!hasModifier && e.key.length === 1 && !isUnicodeBrailleChar(e.key)) {
        e.preventDefault();
      }
    },
    [enabled],
  );

  const handleKeyUp = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!enabled) return;
      const res = processPerkinsKeyUp(stateRef.current, e.code);
      if (res.handled) {
        e.preventDefault();
        if (res.committedChar) {
          onInsertBrailleChar(res.committedChar);
        }
      }
    },
    [enabled, onInsertBrailleChar],
  );

  return { handleKeyDown, handleKeyUp, resetChord };
}
