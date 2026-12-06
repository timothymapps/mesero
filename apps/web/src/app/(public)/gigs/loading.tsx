// Gig board skeleton (T1812): same header, filter bar and two-column card grid as the board, so the swap does not move the page.
import { LoadingRegion, Skeleton } from 'components/ui/skeleton';

export default function Loading() {
  return (
    <LoadingRegion className="mx-auto w-full max-w-5xl px-4 py-8">
      <header className="flex flex-col gap-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </header>
      <Skeleton className="h-12 w-full" />
      <ul className="grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <Skeleton className="h-56 w-full rounded-lg" />
          </li>
        ))}
      </ul>
    </LoadingRegion>
  );
}
