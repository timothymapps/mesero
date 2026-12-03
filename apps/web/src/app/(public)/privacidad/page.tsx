import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { LegalDocument } from 'components/legal/LegalDocument';
import { PrivacyPolicy } from 'constants/PrivacyPolicy';

export const metadata: Metadata = {
  title: esPR.legal.privacy.metaTitle,
};

export default function PrivacyPage() {
  return <LegalDocument title={esPR.legal.privacy.title} markdown={PrivacyPolicy} />;
}
