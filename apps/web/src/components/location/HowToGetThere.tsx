// "Cómo llegar" (T1500): the restaurant's address and an "Abrir en mapas" link, for people revealLocation allowed
// (staff, and gig workers with a live booking). Takes the already-revealed location; it decides nothing itself.
// No embedded map: the link opens Google Maps (the app on phones that have it) in a new tab.
import { esPR } from '@mesero/ui/i18n';
import { addressText, mapsUrl, type MapsLocation } from '../../lib/location';

const W = esPR.location.worker;

export function HowToGetThere({ location }: { location: MapsLocation }) {
  const text = addressText(location);
  const url = mapsUrl(location);
  if (!text && !url) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
      <p className="font-semibold text-foreground">{W.title}</p>
      {text ? <p className="text-foreground">{text}</p> : null}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="self-start font-medium text-primary underline">
          {W.openInMaps}
          <span className="sr-only"> {W.newTab}</span>
        </a>
      ) : null}
    </div>
  );
}
