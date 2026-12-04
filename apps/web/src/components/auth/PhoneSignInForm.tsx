'use client';

import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { authClient } from 'lib/auth/client';
import { normalizePhone, maskPhone } from 'lib/auth/phone';
import { esPR } from '@mesero/ui/i18n';
import { Button } from 'components/ui/button';
import { Input } from 'components/ui/input';
import { Label } from 'components/ui/label';
import { phoneErrorMessage } from './auth-errors';

const RESEND_SECONDS = 60;

const phoneSchema = z.object({
  phone: z
    .string()
    .refine((value) => normalizePhone(value) !== null, { message: esPR.auth.phone.invalid }),
});

const codeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, { message: esPR.auth.phone.codeInvalid }),
});

type PhoneSignInFormProps = {
  /** Destination after a successful code verification. Must already be a safe relative path. */
  next: string;
  /** Set while the terms consent box is unticked: the send-code button stays disabled (T212). */
  disabled?: boolean;
};

type Step = { kind: 'phone' } | { kind: 'code'; phoneNumber: string };

export function PhoneSignInForm({ next, disabled = false }: PhoneSignInFormProps) {
  const [step, setStep] = useState<Step>({ kind: 'phone' });

  if (step.kind === 'code') {
    return (
      <CodeStep
        key={step.phoneNumber}
        phoneNumber={step.phoneNumber}
        next={next}
        onChangeNumber={() => setStep({ kind: 'phone' })}
      />
    );
  }
  return (
    <PhoneStep disabled={disabled} onCodeSent={(phoneNumber) => setStep({ kind: 'code', phoneNumber })} />
  );
}

function PhoneStep({
  onCodeSent,
  disabled,
}: {
  onCodeSent: (phoneNumber: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [sendError, setSendError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ phone: string }>({ resolver: zodResolver(phoneSchema), defaultValues: { phone: '' } });

  async function onSubmit({ phone }: { phone: string }) {
    if (disabled) return;
    setSendError(null);
    const phoneNumber = normalizePhone(phone);
    if (!phoneNumber) return; // Unreachable after schema validation; kept as a type guard.
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber });
    if (error) {
      setSendError(phoneErrorMessage(error, 'send'));
      return;
    }
    onCodeSent(phoneNumber);
  }

  const inputId = `${id}-phone`;
  const helperId = `${id}-phone-helper`;
  const errorId = `${id}-phone-error`;
  const phoneError = errors.phone?.message;

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>{esPR.auth.phone.label}</Label>
        <Input
          id={inputId}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          aria-describedby={phoneError ? `${helperId} ${errorId}` : helperId}
          aria-invalid={phoneError ? true : undefined}
          {...register('phone')}
        />
        <p id={helperId} className="text-sm text-muted-foreground">
          {esPR.auth.phone.helper}
        </p>
        {phoneError ? (
          <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
            {phoneError}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        variant="outline"
        size="lg"
        disabled={isSubmitting || disabled}
        aria-busy={isSubmitting}
        className="w-full"
      >
        {isSubmitting ? esPR.auth.phone.sending : esPR.auth.phone.send}
      </Button>

      {sendError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {sendError}
        </p>
      ) : null}
    </form>
  );
}

function CodeStep({
  phoneNumber,
  next,
  onChangeNumber,
}: {
  phoneNumber: string;
  next: string;
  onChangeNumber: () => void;
}) {
  const id = useId();
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ code: string }>({ resolver: zodResolver(codeSchema), defaultValues: { code: '' } });

  // Countdown before a resend is allowed. Restarted by resend() via setResendIn.
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  async function onVerify({ code }: { code: string }) {
    setVerifyError(null);
    const { error } = await authClient.phoneNumber.verify({ phoneNumber, code });
    if (error) {
      setVerifyError(phoneErrorMessage(error, 'verify'));
      return;
    }
    window.location.assign(next);
  }

  async function resend() {
    setResendError(null);
    setResending(true);
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber });
    setResending(false);
    if (error) {
      setResendError(phoneErrorMessage(error, 'send'));
      return;
    }
    setResendIn(RESEND_SECONDS);
  }

  const inputId = `${id}-code`;
  const codeError = errors.code?.message;
  const canResend = resendIn <= 0 && !resending;

  return (
    <form noValidate onSubmit={handleSubmit(onVerify)} className="flex flex-col gap-4">
      <p className="text-sm text-ink">{esPR.auth.phone.codeSent(maskPhone(phoneNumber))}</p>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>{esPR.auth.phone.codeLabel}</Label>
        <Input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          aria-invalid={codeError ? true : undefined}
          className="text-center text-lg tracking-widest"
          {...register('code')}
        />
        {codeError ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {codeError}
          </p>
        ) : null}
      </div>

      <Button type="submit" size="lg" disabled={isSubmitting} aria-busy={isSubmitting} className="w-full">
        {isSubmitting ? esPR.auth.phone.verifying : esPR.auth.phone.verify}
      </Button>

      {verifyError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {verifyError}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => void resend()} disabled={!canResend}>
          {resendIn > 0 ? esPR.auth.phone.resendIn(resendIn) : esPR.auth.phone.resend}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onChangeNumber}>
          {esPR.auth.phone.changeNumber}
        </Button>
      </div>

      {resendError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {resendError}
        </p>
      ) : null}
    </form>
  );
}
