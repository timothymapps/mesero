// Horario skeleton (T1812): title, tab row and the week board frame. The board is full width (data-page-width),
// so the app shell widens the page here too. Gaps, hours and requests inherit this file until they have their own.
import { LoadingRegion, Skeleton } from 'components/ui/skeleton';

export default function Loading() {
  return (
    <LoadingRegion>
      <header className="flex flex-col gap-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </header>
      <div className="flex flex-wrap gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-5 w-24" />
        ))}
      </div>
      <div data-page-width="full" className="flex min-w-0 flex-col">
        <Skeleton className="h-[28rem] w-full rounded-panel" />
      </div>
    </LoadingRegion>
  );
}
