import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { HomeStory } from 'components/home/HomeStory';

export const metadata: Metadata = {
  title: esPR.home.metaTitle,
  description: esPR.home.metaDescription,
};

export default function HomePage() {
  return <HomeStory />;
}
