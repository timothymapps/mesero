import type { ReactNode } from 'react';
import { COMPANY_INFO } from 'constants/companyInfo';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-lg ring-1 ring-gray-200">
        <p className="text-center text-lg font-semibold tracking-tight text-gray-900">{COMPANY_INFO.name}</p>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
