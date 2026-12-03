import Link from 'next/link';
import { COMPANY_INFO } from 'constants/companyInfo';

// Placeholder home rendered by the App Router. T201 ports the public shell here.
export default function HomePage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="text-4xl font-bold tracking-tight">{COMPANY_INFO.name}</h1>
      <p className="mt-4 text-lg text-gray-600">
        Turnos, personal y gigs para restaurantes en Puerto Rico.
      </p>
      <p className="mt-8">
        <Link href="/login" className="font-semibold text-indigo-600 hover:text-indigo-500">
          Iniciar sesión →
        </Link>
      </p>
    </main>
  );
}
