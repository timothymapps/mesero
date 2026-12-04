// The signed-in user's Google photo (T1102). Read from core's User.image for the session user only, and only the
// `image` column is selected. The URL must pass the image policy (T1100) before it is saved or offered. Nothing is
// copied at sign-in: the user opts in from Mi perfil.
import 'server-only';
import { safeImageUrl } from '@mesero/contracts';
import { db } from 'lib/db';
import { imagePolicy } from 'lib/images';

/** The Google photo of this user when it passes the image policy, otherwise null. */
export async function googlePhotoOf(userId: string): Promise<string | null> {
  const row = await db().user.findUnique({ where: { id: userId }, select: { image: true } });
  return safeImageUrl(row?.image, imagePolicy());
}
