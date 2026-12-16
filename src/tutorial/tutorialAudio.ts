import { globalAudio } from '../audio/AudioManager';

let lastTypeTick = 0;

/** Short, throttled typewriter tick. Uses the existing UI SFX bus. */
export function playTypeTick(): void {
  const now = performance.now();
  if (now - lastTypeTick < 55) return;
  lastTypeTick = now;
  globalAudio.playUiSound();
}

export function playCueChime(): void {
  globalAudio.playUiSound();
}
