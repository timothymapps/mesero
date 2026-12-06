'use client';

import { useId } from 'react';
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { Store, User } from 'lucide-react';
import { esPR } from '@mesero/ui/i18n';
import { cn } from 'lib/utils';
import type { SignInDestination } from './destination';

type DestinationChoiceProps = {
  value: SignInDestination | null;
  onChange: (value: SignInDestination) => void;
};

const OPTIONS: { value: SignInDestination; label: string; Icon: typeof User }[] = [
  { value: 'gigs', label: esPR.auth.destination.gigs, Icon: User },
  { value: 'restaurants', label: esPR.auth.destination.restaurant, Icon: Store },
];

/**
 * "Busco turnos / Tengo un restaurante" as a radio group (arrow keys move the selection). Picking one only changes
 * the page the browser opens after sign-in.
 */
export function DestinationChoice({ value, onChange }: DestinationChoiceProps) {
  const legendId = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend id={legendId} className="text-sm font-semibold text-ink">
        {esPR.auth.destination.legend}
      </legend>
      <RadioGroupPrimitive.Root
        aria-labelledby={legendId}
        value={value ?? ''}
        onValueChange={(next) => onChange(next as SignInDestination)}
        className="grid grid-cols-2 gap-3"
      >
        {OPTIONS.map(({ value: option, label, Icon }) => (
          <RadioGroupPrimitive.Item
            key={option}
            value={option}
            className={cn(
              'flex min-h-14 items-center gap-3 rounded-control border-2 border-input bg-surface px-3 py-2 text-left text-sm font-semibold text-ink shadow-soft transition-motion-colors hover:bg-accent focus-visible:outline-none',
              'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
    </fieldset>
  );
}
