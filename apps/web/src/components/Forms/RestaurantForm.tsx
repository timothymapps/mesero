'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MUNICIPIOS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { createRestaurant, updateRestaurant } from '../../actions/restaurants';
import { TipPolicyPreview } from '../owner/TipPolicyPreview';
import { TIP_POLICIES, restaurantFormSchema, type RestaurantFormValues, type TipPolicyValue } from './restaurantSchemas';

const TOWNS = [...MUNICIPIOS].sort((a, b) => a.name.localeCompare(b.name, 'es'));

const TIP_POLICY_LABELS: Record<TipPolicyValue, string> = {
  POOLED: esPR.home.tipPolicies.pozoComun.name,
  INDIVIDUAL: esPR.home.tipPolicies.individuales.name,
  NONE: esPR.home.tipPolicies.sinPropinas.name,
};

export type RestaurantFormProps =
  | { mode: 'create' }
  | { mode: 'edit'; restaurantId: string; defaultValues: RestaurantFormValues };

const EMPTY_VALUES: RestaurantFormValues = {
  name: '',
  // Empty on purpose: the owner must pick a town; the schema rejects '' with a field error.
  townCode: '' as RestaurantFormValues['townCode'],
  addressLine: '',
  description: '',
  tipPolicy: 'INDIVIDUAL',
  tipNote: '',
  isListed: false,
};

export function RestaurantForm(props: RestaurantFormProps) {
  const id = useId();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const defaultValues = props.mode === 'edit' ? props.defaultValues : EMPTY_VALUES;
  const form = useForm<RestaurantFormValues>({
    resolver: zodResolver(restaurantFormSchema),
    defaultValues,
  });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = form;

  const tipPolicy = watch('tipPolicy');
  const tipNote = watch('tipNote');

  function applyServerErrors(fieldErrors?: Record<string, string[]>) {
    if (!fieldErrors) return;
    for (const [field, messages] of Object.entries(fieldErrors)) {
      const message = messages[0];
      if (message) setError(field as keyof RestaurantFormValues, { type: 'server', message });
    }
  }

  async function onSubmit(values: RestaurantFormValues) {
    setServerError(null);
    setSaved(false);
    if (props.mode === 'create') {
      const result = await createRestaurant(values);
      if (!result.ok) {
        applyServerErrors(result.fieldErrors);
        setServerError(result.error);
        return;
      }
      router.push(`/restaurants/${result.restaurantId}/positions?nuevo=1`);
      return;
    }
    const result = await updateRestaurant(props.restaurantId, values);
    if (!result.ok) {
      applyServerErrors(result.fieldErrors);
      setServerError(result.error);
      return;
    }
    setSaved(true);
    router.refresh();
  }

  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: string) => `${id}-${name}-error`;
  const describedBy = (name: keyof RestaurantFormValues, hasHelper = false) =>
    [hasHelper ? fieldId(`${name}-helper`) : null, errors[name] ? errorId(name) : null]
      .filter(Boolean)
      .join(' ') || undefined;
  const errorText = (name: keyof RestaurantFormValues) => {
    const message = errors[name]?.message;
    return message ? (
      <p id={errorId(name)} role="alert" className="text-sm text-red-700">
        {message}
      </p>
    ) : null;
  };

  const inputClass =
    'rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-gray-900 focus:outline-none';

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId('name')} className="text-sm font-medium text-gray-900">
          {esPR.owner.form.nameLabel}
        </label>
        <input
          id={fieldId('name')}
          type="text"
          className={inputClass}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describedBy('name')}
          {...register('name')}
        />
        {errorText('name')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId('townCode')} className="text-sm font-medium text-gray-900">
          {esPR.owner.form.townLabel}
        </label>
        <select
          id={fieldId('townCode')}
          className={inputClass}
          aria-invalid={errors.townCode ? true : undefined}
          aria-describedby={describedBy('townCode')}
          {...register('townCode')}
        >
          <option value="">{esPR.owner.form.townPlaceholder}</option>
          {TOWNS.map((town) => (
            <option key={town.code} value={town.code}>
              {town.name}
            </option>
          ))}
        </select>
        {errorText('townCode')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId('addressLine')} className="text-sm font-medium text-gray-900">
          {esPR.owner.form.addressLabel}
        </label>
        <p id={fieldId('addressLine-helper')} className="text-xs text-gray-600">
          {esPR.owner.form.addressHelper}
        </p>
        <input
          id={fieldId('addressLine')}
          type="text"
          className={inputClass}
          aria-describedby={describedBy('addressLine', true)}
          {...register('addressLine')}
        />
        {errorText('addressLine')}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId('description')} className="text-sm font-medium text-gray-900">
          {esPR.owner.form.descriptionLabel}
        </label>
        <textarea
          id={fieldId('description')}
          rows={3}
          className={inputClass}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={describedBy('description')}
          {...register('description')}
        />
        {errorText('description')}
      </div>

      <fieldset className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId('tipPolicy')} className="text-sm font-medium text-gray-900">
            {esPR.owner.form.tipPolicyLabel}
          </label>
          <select
            id={fieldId('tipPolicy')}
            className={inputClass}
            aria-describedby={fieldId('tipPolicy-helper')}
            {...register('tipPolicy')}
          >
            {TIP_POLICIES.map((policy) => (
              <option key={policy} value={policy}>
                {TIP_POLICY_LABELS[policy]}
              </option>
            ))}
          </select>
          <p id={fieldId('tipPolicy-helper')} className="text-xs text-gray-600">
            {esPR.owner.form.tipPolicyHelper}
          </p>
          {errorText('tipPolicy')}
        </div>
        <TipPolicyPreview tipPolicy={tipPolicy} tipNote={tipNote} />
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={fieldId('tipNote')} className="text-sm font-medium text-gray-900">
          {esPR.owner.form.tipNoteLabel}
        </label>
        <p id={fieldId('tipNote-helper')} className="text-xs text-gray-600">
          {esPR.owner.form.tipNoteHelper}
        </p>
        <textarea
          id={fieldId('tipNote')}
          rows={2}
          className={inputClass}
          aria-invalid={errors.tipNote ? true : undefined}
          aria-describedby={describedBy('tipNote', true)}
          {...register('tipNote')}
        />
        {errorText('tipNote')}
      </div>

      {props.mode === 'edit' ? (
        <div className="flex items-center gap-2">
          <input id={fieldId('isListed')} type="checkbox" className="h-4 w-4" {...register('isListed')} />
          <label htmlFor={fieldId('isListed')} className="text-sm text-gray-900">
            {esPR.owner.form.isListedLabel}
          </label>
        </div>
      ) : null}

      {serverError ? (
        <p role="alert" className="text-sm text-red-700">
          {serverError}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-green-700">
          {esPR.owner.form.saved}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="self-start rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {isSubmitting
          ? esPR.owner.form.submitting
          : props.mode === 'create'
            ? esPR.owner.form.createSubmit
            : esPR.owner.form.saveSubmit}
      </button>
    </form>
  );
}
