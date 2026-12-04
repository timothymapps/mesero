import type { NextConfig } from 'next';
import { withBotId } from 'botid/next/config';
import { securityHeaders } from './src/lib/security-headers';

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
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders({ nodeEnv: process.env.NODE_ENV, vercelEnv: process.env.VERCEL_ENV }),
      },
    ];
  },
};

export default withBotId(config);
