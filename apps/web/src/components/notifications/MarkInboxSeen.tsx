'use client';
// Marks the list read once it has been shown (T1822), then tells the sidebar to drop its unread dot.
import { useEffect } from 'react';
import { markInboxSeenAction } from './actions';
import { INBOX_SEEN_EVENT } from './inbox';

export function MarkInboxSeen({ upTo }: { upTo: string }) {
  useEffect(() => {
    let live = true;
    void markInboxSeenAction(upTo).then((r) => {
      if (live && r?.ok) window.dispatchEvent(new Event(INBOX_SEEN_EVENT));
    });
    return () => {
      live = false;
    };
  }, [upTo]);
  return null;
}
