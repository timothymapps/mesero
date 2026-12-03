/** @type {import('next').NextConfig} */
const config = {
  // Legacy tRPC client (removed in T290) still reads these. Inlined at build time.
  env: {
    APP_URL: process.env.APP_URL ?? '',
    WS_URL: process.env.WS_URL ?? '',
  },
};

module.exports = config;
