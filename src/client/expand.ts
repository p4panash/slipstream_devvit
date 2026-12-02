// The game belongs in Reddit's big window (expanded mode). If it ever loads in the small post
// instead, the Start button opens the big window first; the race starts there.
import { getWebViewMode, requestExpandedMode } from '@devvit/web/client';

/** True only inside Reddit, in the small (inline) post. */
export const inSmallPost = (): boolean => {
  try {
    return getWebViewMode() === 'inline';
  } catch {
    // Outside Reddit (the local glimpse): there is no small post.
    return false;
  }
};

/** Asks Reddit for the big window with the game; false if it can't. */
export const openBigWindow = (event: MouseEvent): boolean => {
  try {
    requestExpandedMode(event, 'game');
    return true;
  } catch {
    return false;
  }
};
