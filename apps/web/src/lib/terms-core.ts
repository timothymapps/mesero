// Terms acceptance (T212), DB part. Pure over a Prisma client for tests.
import type { PrismaClient } from '../generated/prisma/client';
import { TERMS_VERSION } from '../constants/legal';

type Users = Pick<PrismaClient, 'user'>;

export async function hasAcceptedCurrentTerms(prisma: Users, userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { termsVersion: true } });
  return u?.termsVersion === TERMS_VERSION;
}

/** Records acceptance of the CURRENT version only; any other version string is refused. */
export async function recordTermsAcceptance(
  prisma: Users,
  userId: string,
  version: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (version !== TERMS_VERSION) return false;
  await prisma.user.update({ where: { id: userId }, data: { termsVersion: version, termsAcceptedAt: now } });
  return true;
}
