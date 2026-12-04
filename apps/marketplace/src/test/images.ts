// Image URL policy for tests: the production default host list, no localhost (NODE_ENV=test).
import { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy } from '@mesero/contracts';

export const TEST_IMAGES = imageUrlPolicy(DEFAULT_IMAGE_URL_HOSTS, 'test');
export const GOOGLE_PHOTO = 'https://lh3.googleusercontent.com/a/test-photo=s96-c';
