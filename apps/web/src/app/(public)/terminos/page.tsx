import type { Metadata } from 'next';
import { esPR } from '@mesero/ui/i18n';
import { LegalDocument } from 'components/legal/LegalDocument';
import { TermsOfService } from 'constants/TermsOfService';

export const metadata: Metadata = {
  title: esPR.legal.terms.metaTitle,
};

export default function TermsPage() {
  return <LegalDocument title={esPR.legal.terms.title} markdown={TermsOfService} />;
}
