// Equipo skeleton (T1812): the page header (same classes as PageHeader) and the member list rows.
import { LoadingRegion, Skeleton } from 'components/ui/skeleton';

export default function Loading() {
  return (
    <LoadingRegion>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-panel bg-warm px-5 py-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </div>
      </header>
      <div className="flex flex-col divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-11 w-24" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
