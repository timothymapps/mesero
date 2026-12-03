// Prints a new ES256 key pair for one service. Never writes files.
// Usage: pnpm --filter @mesero/service-auth gen-keys
// Put the private key in that service's SERVICE_JWT_PRIVATE_KEY and the public key in the
// SERVICE_PUBLIC_KEYS map of every service it calls. Do not paste keys into chat or commit them.
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';

const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
process.stdout.write(`${await exportPKCS8(privateKey)}\n${await exportSPKI(publicKey)}\n`);
