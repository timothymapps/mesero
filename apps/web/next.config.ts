import type { NextConfig } from 'next';
import { withBotId } from 'botid/next/config';

const config: NextConfig = {
  // Workspace packages ship TypeScript sources.
  transpilePackages: [
    '@mesero/ui',
    '@mesero/contracts',
    '@mesero/env',
    '@mesero/events',
    '@mesero/observability',
    '@mesero/scheduler-ui',
  ],
  serverExternalPackages: ['pino', 'pg'],
};

export default withBotId(config);
