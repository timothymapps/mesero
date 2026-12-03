'use server';
// The ONLY action that returns another user's phone number (ContactRevealDto). Owner + live grant, checked
// and logged in server/authz. Every refusal looks the same to the caller.
import { z } from 'zod';
import { AuthzError, revealPhone } from '../server/authz';

export type RevealResult = { ok: true; phoneE164: string } | { ok: false };

const Input = z.object({ restaurantId: z.string().min(1).max(64), workerUserId: z.string().min(1).max(64) });

export async function revealPhoneAction(input: unknown): Promise<RevealResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    return { ok: true, phoneE164: await revealPhone(parsed.data.restaurantId, parsed.data.workerUserId) };
  } catch (e) {
    if (e instanceof AuthzError) return { ok: false };
    throw e;
  }
}
