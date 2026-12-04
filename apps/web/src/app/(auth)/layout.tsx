import type { ReactNode } from 'react';
import Wordmark from 'components/Header/Wordmark';
import { AuthIllustration } from 'components/auth/AuthIllustration';

// Split sign-in layout (M12): the form panel sits on the ivory canvas on the left, and a decorative crop fills the
// right half from 1024 px up. Below that the form is full width and the illustration is not rendered.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-2">
      <div className="flex flex-col px-4 py-6 sm:px-8 lg:px-12 lg:py-10">
        <Wordmark />
        <div className="flex flex-1 items-center py-8">
          <div className="mx-auto w-full max-w-md rounded-panel bg-surface p-6 shadow-soft sm:p-8">{children}</div>
        </div>
      </div>
      <AuthIllustration />
    </main>
  );
}
