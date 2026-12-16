import { describe, it, expect } from 'vitest';
import { shouldKeepAwakeDuringFeed } from '@/src/utils/breastfeedWakeLock';

describe('shouldKeepAwakeDuringFeed (issue #311)', () => {
  it('keeps the screen awake while the timer runs', () => {
    expect(shouldKeepAwakeDuringFeed({ isPaused: false })).toBe(true);
  });

  it('lets the screen sleep when paused or when no feed is active', () => {
    expect(shouldKeepAwakeDuringFeed({ isPaused: true })).toBe(false);
    expect(shouldKeepAwakeDuringFeed(null)).toBe(false);
  });
});
