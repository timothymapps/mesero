// Image URL policy for Core (T1100): IMAGE_URL_HOSTS, and localhost only in development. Logos read from the
// database pass through it before they reach a page (a stored value that fails the rule is shown as no logo).
import { imageUrlPolicy, type ImageUrlPolicy } from '@mesero/contracts';
import { env } from './env';

export function imagePolicy(): ImageUrlPolicy {
  const cfg = env();
  return imageUrlPolicy(cfg.IMAGE_URL_HOSTS, cfg.NODE_ENV);
}
