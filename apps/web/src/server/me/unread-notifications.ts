// Whether the user has unread in-app notifications (T1822), for the dot on the sidebar's Notificaciones link.
// Best effort: a failure (service down, not configured) or an answer slower than WAIT_MS is "no dot", so the shell
// never waits long on it or fails because of it.
import 'server-only';
import { notifications, workerContext } from '../clients';

export const WAIT_MS = 1_500;

export async function hasUnreadNotifications(userId: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), WAIT_MS);
  });
  try {
    const ask = notifications()
      .myInbox(workerContext(userId), { limit: 1 })
      .then((page) => page.unreadCount > 0)
      .catch(() => false);
    return await Promise.race([ask, giveUp]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
