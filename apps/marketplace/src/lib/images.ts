// Image URL policy for this service (T1100): IMAGE_URL_HOSTS, and localhost only in development. Domain code takes
// the policy as an argument; routes and deps build it here.
import { DEFAULT_IMAGE_URL_HOSTS, imageUrlPolicy, type ImageUrlPolicy } from '@mesero/contracts';
import { env } from './env';

export function imagePolicy(): ImageUrlPolicy {
  const cfg = env();
  return imageUrlPolicy(cfg.IMAGE_URL_HOSTS ?? DEFAULT_IMAGE_URL_HOSTS, cfg.NODE_ENV);
}
