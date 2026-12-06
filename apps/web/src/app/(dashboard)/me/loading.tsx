// /me skeleton (T1812): the tab row stays in me/layout.tsx, so only the page body is a placeholder here.
import { LoadingRegion, Skeleton } from 'components/ui/skeleton';

export default function Loading() {
  return (
    <LoadingRegion>
      <header className="flex flex-col gap-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </header>
      <div className="flex flex-col gap-4 rounded-panel border border-border bg-card p-6">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </LoadingRegion>
  );
}
