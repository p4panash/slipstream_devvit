// Touch or keys: a first guess from the pointer, then whatever the player actually uses.
export type Platform = 'touch' | 'keys';

export const guessPlatform = (): Platform => {
  try {
    if (window.matchMedia('(pointer: coarse)').matches) return 'touch';
  } catch {
    // No matchMedia: fall through.
  }
  return 'keys';
};

const GAME_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowDown',
  'a',
  'A',
  'd',
  'D',
  's',
  'x',
  ' ',
  'Enter',
]);

/** Calls back whenever the player switches between touch and keys. Returns the unsubscribe. */
export const watchPlatform = (on: (p: Platform) => void): (() => void) => {
  const kd = (e: KeyboardEvent): void => {
    if (GAME_KEYS.has(e.key)) on('keys');
  };
  const pd = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') on('touch');
  };
  window.addEventListener('keydown', kd, true);
  window.addEventListener('pointerdown', pd, true);
  return () => {
    window.removeEventListener('keydown', kd, true);
    window.removeEventListener('pointerdown', pd, true);
  };
};
