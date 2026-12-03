import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { HomeSections } from 'components/Layout/PublicSections';

export const metadata: Metadata = {
  title: esPR.home.metaTitle,
  description: esPR.home.metaDescription,
};

export default function HomePage() {
  return <HomeSections />;
}
