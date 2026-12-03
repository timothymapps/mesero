// Server gate: every signed-in area requires the current terms. Consent given at sign-up (checkbox → cookie)
// is recorded here on the first request; otherwise the user is sent to the acceptance page.
import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { TERMS_ACCEPT_PATH, TERMS_CONSENT_COOKIE } from 'constants/legal';
import { db } from 'lib/db';
import { hasAcceptedCurrentTerms, recordTermsAcceptance } from './terms-core';

export async function requireTermsAccepted(userId: string): Promise<void> {
  const prisma = db();
  if (await hasAcceptedCurrentTerms(prisma, userId)) return;
  const consent = (await cookies()).get(TERMS_CONSENT_COOKIE)?.value;
  if (consent && (await recordTermsAcceptance(prisma, userId, decodeURIComponent(consent)))) return;
  redirect(TERMS_ACCEPT_PATH);
}
