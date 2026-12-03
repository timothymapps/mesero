// Entry point for `@better-auth/cli generate` only (it needs an exported `auth`). Not imported by the app.
import { createAuth } from './server';

export const auth = createAuth();
