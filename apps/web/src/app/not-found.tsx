import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-6 py-24 text-center">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-2 text-3xl font-bold">Página no encontrada</h1>
      <p className="mt-4 text-gray-600">La página que buscas no existe o se movió.</p>
      <Link href="/" className="mt-8 inline-block font-semibold text-indigo-600 hover:text-indigo-500">
        Volver al inicio
      </Link>
    </main>
  );
}
