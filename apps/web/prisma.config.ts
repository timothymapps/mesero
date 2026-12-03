import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Migrations use the DIRECT (non-pooled) URL and run as the service role `svc_core`, so it owns its tables.
// The runtime client connects through the pooled DATABASE_URL (see src/lib/db.ts).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DIRECT_URL ?? '',
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
