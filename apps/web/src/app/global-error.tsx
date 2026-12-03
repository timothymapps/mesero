'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es-PR">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '6rem 1.5rem', textAlign: 'center' }}>
        <h1>Algo salió mal</h1>
        <button type="button" onClick={reset}>
          Reintentar
        </button>
      </body>
    </html>
  );
}
