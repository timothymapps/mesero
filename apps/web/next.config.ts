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
    '@mesero/matching',
    '@mesero/observability',
    '@mesero/scheduler-ui',
  ],
  serverExternalPackages: ['pino', 'pg'],
  poweredByHeader: false,
  experimental: {
    // Photo and logo uploads (T1104) are Server Actions with files up to 2 MB (checked again in server/uploads);
    // the default is 1 MB. 2 MB + 64 KB leaves room for the multipart overhead, nothing more.
    serverActions: { bodySizeLimit: 2 * 1024 * 1024 + 64 * 1024 },
  },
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
