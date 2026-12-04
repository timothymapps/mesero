'use client';

// Saves a card for the restaurant. The card is typed only into Stripe's PaymentElement: this component never sees
// card numbers, and the server only receives the SetupIntent id after Stripe confirmed it.
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import { esPR } from '@mesero/ui/i18n';
import { finishCardSetupAction, startCardSetupAction } from './actions';

const copy = esPR.payments.method;

/**
 * The publishable key, only when it is a test key. Next inlines NEXT_PUBLIC_* at build time. Live keys are refused
 * until the human go-live step (docs/payments.md, G6), so anything else means "card entry unavailable".
 */
export function testPublishableKey(): string | null {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  return typeof key === 'string' && key.startsWith('pk_test_') ? key : null;
}

export function CardForm({ restaurantId, hasCard }: { restaurantId: string; hasCard: boolean }) {
  const router = useRouter();
  const pk = testPublishableKey();
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (pk === null) {
    return (
      <p role="status" className="text-sm text-gray-700">
        {esPR.payments.cardUnavailable}
      </p>
    );
  }

  async function openForm() {
    setOpening(true);
    setError(null);
    const res = await startCardSetupAction(restaurantId);
    setOpening(false);
    if (!res.ok) {
      setError(copy.setupUnavailable);
      return;
    }
    // Stripe.js is loaded only when the form is actually opened.
    setStripePromise(loadStripe(pk as string));
    setClientSecret(res.clientSecret);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setClientSecret(null);
    setStripePromise(null);
    setError(null);
  }

  if (!open || clientSecret === null || stripePromise === null) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={openForm}
          disabled={opening}
          className="inline-flex self-start rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
        >
          {opening ? copy.opening : hasCard ? copy.replace : copy.add}
        </button>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <Elements stripe={stripePromise} options={{ clientSecret }}>
      <SetupForm
        restaurantId={restaurantId}
        onCancel={close}
        onSaved={() => {
          close();
          router.refresh();
        }}
      />
    </Elements>
  );
}

function SetupForm({ restaurantId, onCancel, onSaved }: { restaurantId: string; onCancel: () => void; onSaved: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);
    const { error: stripeError, setupIntent } = await stripe.confirmSetup({ elements, redirect: 'if_required' });
    if (stripeError) {
      // Stripe's own message for the user (e.g. a card was declined at entry), never service text.
      setError(stripeError.message ?? copy.cardError);
      setSubmitting(false);
      return;
    }
    const res = setupIntent ? await finishCardSetupAction(restaurantId, setupIntent.id) : null;
    setSubmitting(false);
    if (!res || !res.ok) {
      setError(copy.saveError);
      return;
    }
    onSaved();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <PaymentElement />
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!stripe || !elements || submitting}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60"
        >
          {submitting ? copy.saving : copy.save}
        </button>
        <button type="button" onClick={onCancel} disabled={submitting} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-60">
          {copy.cancel}
        </button>
      </div>
    </form>
  );
}
