'use client';

import { useWakeLock } from '@/src/hooks/useWakeLock';

/** Holds a screen wake lock while mounted; useWakeLock acquires on mount and releases on unmount. */
export default function KeepScreenAwake() {
  useWakeLock();
  return null;
}
