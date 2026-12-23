import { expect, test } from 'vitest';
import { judgePass } from '../src/session.ts';

test('the judges pass is read from after the #, kept for the next load, and nothing else is taken for it', () => {
  const kept = new Map<string, string>();
  const at = (hash: string) => {
    Object.assign(globalThis, {
      location: { hash },
      sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    });
    return judgePass();
  };
  expect(at('')).toBeNull();
  expect(at('#counter')).toBeNull();
  expect(at('#judge=short')).toBeNull();
  expect(at('#judge=abcdef0123456789')).toBe('abcdef0123456789');
  expect(at('')).toBe('abcdef0123456789');
});
