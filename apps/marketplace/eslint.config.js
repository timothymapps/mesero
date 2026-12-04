import base from '@mesero/eslint-config';

export default [...base, { ignores: ['src/generated/**', 'next-env.d.ts'] }];
