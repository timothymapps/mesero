// "Para ti" skeleton (T1812): the heading block and the ranked posting cards, matching the for-you page.
import { LoadingRegion, Skeleton } from 'components/ui/skeleton';

export default function Loading() {
  return (
    <LoadingRegion>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <ul className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Skeleton className="h-44 w-full rounded-panel" />
          </li>
        ))}
      </ul>
    </LoadingRegion>
  );
}
