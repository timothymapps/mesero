import { initBotId } from 'botid/client/core';

// Vercel BotID: attaches the challenge to these requests; the server checks it in sendOTP (lib/auth/server.ts).
initBotId({
  protect: [{ path: '/api/auth/phone-number/send-otp', method: 'POST' }],
});
