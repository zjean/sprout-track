import type { ActiveBreastFeedResponse } from '@/app/api/types';

/** Issue #311: hold the screen awake while a breastfeeding timer is running (not paused). */
export function shouldKeepAwakeDuringFeed(activeFeed: Pick<ActiveBreastFeedResponse, 'isPaused'> | null): boolean {
  return !!activeFeed && !activeFeed.isPaused;
}
