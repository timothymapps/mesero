'use client';

import { useEffect } from 'react';

// Never render error.message: it can contain internal details. The digest correlates with server logs.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('route error', error.digest ?? '');
  }, [error]);

  return (
    <main className="mx-auto max-w-xl px-6 py-24 text-center">
      <h1 className="text-3xl font-bold">Algo salió mal</h1>
      <p className="mt-4 text-gray-600">Intenta de nuevo. Si el problema sigue, contáctanos.</p>
      {error.digest ? <p className="mt-2 text-xs text-gray-400">Código: {error.digest}</p> : null}
      <button
        type="button"
        onClick={reset}
        className="mt-8 rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500"
      >
        Reintentar
      </button>
    </main>
  );
}
