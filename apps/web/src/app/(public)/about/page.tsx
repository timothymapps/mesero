import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { AboutSections } from 'components/Layout/PublicSections';

export const metadata: Metadata = {
  title: esPR.about.metaTitle,
  description: esPR.about.metaDescription,
};

export default function AboutPage() {
  return <AboutSections />;
}
