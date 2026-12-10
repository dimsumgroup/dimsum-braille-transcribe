import { describe, expect, it } from 'vitest';
import {
  createPerkinsState,
  processPerkinsKeyDown,
  processPerkinsKeyUp,
} from './usePerkinsInput';

describe('Perkins 6-Key Chorded Input', () => {
  it('chords F+D+K (dots 1-2-5) into ⠓ (h) upon full release', () => {
    const st = createPerkinsState();
    expect(processPerkinsKeyDown(st, 'KeyF', false)).toEqual({ handled: true, committedChar: null });
    expect(processPerkinsKeyDown(st, 'KeyD', false)).toEqual({ handled: true, committedChar: null });
    expect(processPerkinsKeyDown(st, 'KeyK', false)).toEqual({ handled: true, committedChar: null });

    expect(processPerkinsKeyUp(st, 'KeyF')).toEqual({ handled: true, committedChar: null });
    expect(processPerkinsKeyUp(st, 'KeyD')).toEqual({ handled: true, committedChar: null });
    expect(processPerkinsKeyUp(st, 'KeyK')).toEqual({ handled: true, committedChar: '⠓' });
  });

  it('commits Unicode Braille blank (⠀) on Spacebar press/release', () => {
    const st = createPerkinsState();
    expect(processPerkinsKeyDown(st, 'Space', false).handled).toBe(true);
    expect(processPerkinsKeyUp(st, 'Space')).toEqual({ handled: true, committedChar: '⠀' });
  });

  it('commits all 6 dots (F+D+S+J+K+L) into ⠿ (。)', () => {
    const st = createPerkinsState();
    for (const k of ['KeyF', 'KeyD', 'KeyS', 'KeyJ', 'KeyK', 'KeyL']) {
      processPerkinsKeyDown(st, k, false);
    }
    let out: string | null = null;
    for (const k of ['KeyL', 'KeyK', 'KeyJ', 'KeyS', 'KeyD', 'KeyF']) {
      const r = processPerkinsKeyUp(st, k);
      if (r.committedChar) out = r.committedChar;
    }
    expect(out).toBe('⠿');
  });

  it('ignores Ctrl/Alt/Meta shortcuts cleanly', () => {
    const st = createPerkinsState();
    expect(processPerkinsKeyDown(st, 'KeyF', true)).toEqual({ handled: false, committedChar: null });
    expect(processPerkinsKeyDown(st, 'KeyS', true)).toEqual({ handled: false, committedChar: null });
  });
});
