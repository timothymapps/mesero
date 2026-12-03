'use client';

import { createAuthClient } from 'better-auth/react';
import { phoneNumberClient } from 'better-auth/client/plugins';

/** Browser helpers for the auth UI (T203): signIn.social, phoneNumber.sendOtp / verify, signOut, useSession. */
export const authClient = createAuthClient({ plugins: [phoneNumberClient()] });
