'use client';

// One side's rating of a completed match: 1 to 5 stars and an optional comment. Once rated, only the summary shows
// (the API allows an edit for 24 hours; the form does not offer it).
import { useId, useState, type FormEvent } from 'react';
import type { RatingDto } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { rateMatchAsRestaurant, rateMatchAsWorker } from './actions';

const copy = esPR.ratings.rating;
const STARS = [1, 2, 3, 4, 5] as const;
const LABEL: Record<(typeof STARS)[number], string> = {
  1: copy.s1,
  2: copy.s2,
  3: copy.s3,
  4: copy.s4,
  5: copy.s5,
};

export interface MatchRatingFormProps {
  side: 'worker' | 'restaurant';
  /** The restaurant of the match (the restaurant side needs it for its membership check). */
  restaurantId: string;
  matchId: string;
  /** This side's rating when it already exists. */
  existing: RatingDto | null;
}

export function MatchRatingForm({ side, restaurantId, matchId, existing }: MatchRatingFormProps) {
  const id = useId();
  const [stars, setStars] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  if (existing) {
    return (
      <div className="flex flex-col gap-1 text-sm text-foreground">
        <p className="font-semibold">{copy.alreadyRated}</p>
        <p>{copy.yourRating.replace('{stars}', String(existing.stars))}</p>
      </div>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stars === null) return;
    setPending(true);
    setMessage(null);
    const text = comment.trim() || undefined;
    const result =
      side === 'worker'
        ? await rateMatchAsWorker({ matchId, stars, comment: text })
        : await rateMatchAsRestaurant({ restaurantId, matchId, stars, comment: text });
    setPending(false);
    setMessage(result.ok ? { tone: 'ok', text: copy.saved } : { tone: 'error', text: result.message });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold text-foreground">{copy.legend}</legend>
        {STARS.map((n) => (
          <label key={n} className="flex min-h-11 items-center gap-3 text-sm text-foreground">
            <input
              type="radio"
              name={`stars-${id}`}
              value={n}
              checked={stars === n}
              onChange={() => setStars(n)}
              className="size-5 accent-primary"
            />
            {LABEL[n]}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
        {copy.comment}
        <textarea
          className={controlClasses}
          rows={2}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <div>
        <Button type="submit" disabled={pending || stars === null}>
          {copy.submit}
        </Button>
      </div>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm font-medium text-destructive' : 'text-sm text-foreground'}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
