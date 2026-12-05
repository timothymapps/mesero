'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MUNICIPIOS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { createRestaurant, updateRestaurant } from '../../actions/restaurants';
import { CuisinePicker } from 'components/common/CuisinePicker';
import { Button } from 'components/ui/button';
import { controlClasses } from 'components/ui/input';
import { Label } from 'components/ui/label';
import { isInPuertoRico, mapsUrl, parseCoordinate, splitCoordinatePair } from '../../lib/location';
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

const L = esPR.location.form;

type GeoState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'ok' } | { kind: 'error'; text: string };

const EMPTY_VALUES: RestaurantFormValues = {
  name: '',
  // Empty on purpose: the owner must pick a town; the schema rejects '' with a field error.
  townCode: '' as RestaurantFormValues['townCode'],
  addressLine: '',
  addressLine2: '',
  zipCode: '',
  latitude: '',
  longitude: '',
  description: '',
  tipPolicy: 'INDIVIDUAL',
  tipNote: '',
  isListed: false,
  cuisineTypes: [],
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
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = form;

  const tipPolicy = watch('tipPolicy');
  const tipNote = watch('tipNote');
  const cuisineTypes = watch('cuisineTypes');
  const latitude = watch('latitude');
  const longitude = watch('longitude');
  const townCode = watch('townCode');
  const [geo, setGeo] = useState<GeoState>({ kind: 'idle' });

  // "Ver el pin en el mapa": only for a complete pin inside Puerto Rico (opens Google Maps in a new tab; no embedded map).
  const lat = parseCoordinate(latitude);
  const lng = parseCoordinate(longitude);
  const pinUrl =
    lat !== null && lng !== null && isInPuertoRico(lat, lng)
      ? mapsUrl({ townCode, addressLine: null, addressLine2: null, zipCode: null, latitude: lat, longitude: lng })
      : null;

  function setPin(latText: string, lngText: string) {
    setValue('latitude', latText, { shouldDirty: true });
    setValue('longitude', lngText, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  }

  function clearPin() {
    setGeo({ kind: 'idle' });
    setPin('', '');
  }

  function locateMe() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeo({ kind: 'error', text: L.geoUnsupported });
      return;
    }
    setGeo({ kind: 'busy' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPin(position.coords.latitude.toFixed(6), position.coords.longitude.toFixed(6));
        setGeo({ kind: 'ok' });
      },
      () => setGeo({ kind: 'error', text: L.geoError }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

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
      <p id={errorId(name)} role="alert" className="text-sm font-medium text-destructive">
        {message}
      </p>
    ) : null;
  };

  // Shared control look from components/ui (48 px, control border, red border when aria-invalid).
  const inputClass = controlClasses;

  const textField = (
    name: 'addressLine' | 'addressLine2' | 'zipCode',
    label: string,
    autoComplete: string,
    inputMode?: 'numeric',
  ) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={fieldId(name)} className="text-sm font-semibold text-foreground">
        {label}
      </Label>
      <input
        id={fieldId(name)}
        type="text"
        autoComplete={autoComplete}
        inputMode={inputMode}
        className={inputClass}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describedBy(name)}
        {...register(name)}
      />
      {errorText(name)}
    </div>
  );

  const coordinateField = (name: 'latitude' | 'longitude', label: string) => {
    const field = register(name);
    return (
      <div className="flex flex-col gap-1">
        <Label htmlFor={fieldId(name)} className="text-sm font-semibold text-foreground">
          {label}
        </Label>
        <input
          id={fieldId(name)}
          type="text"
          inputMode="decimal"
          className={inputClass}
          aria-invalid={errors[name] ? true : undefined}
          aria-describedby={[fieldId('pin-helper'), errors[name] ? errorId(name) : null].filter(Boolean).join(' ')}
          {...field}
          onPaste={(event) => {
            // "18.4655, -66.1057" as Google Maps copies it fills both boxes.
            const pair = splitCoordinatePair(event.clipboardData.getData('text'));
            if (!pair) return;
            event.preventDefault();
            setPin(pair.latitude, pair.longitude);
          }}
        />
        {errorText(name)}
      </div>
    );
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Label htmlFor={fieldId('name')} className="text-sm font-semibold text-foreground">
          {esPR.owner.form.nameLabel}
        </Label>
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
        <Label htmlFor={fieldId('townCode')} className="text-sm font-semibold text-foreground">
          {esPR.owner.form.townLabel}
        </Label>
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

      <fieldset className="flex flex-col gap-4" aria-describedby={fieldId('location-helper')}>
        <legend className="text-sm font-semibold text-foreground">{L.legend}</legend>
        <p id={fieldId('location-helper')} className="-mt-2 text-sm text-muted-foreground">
          {L.helper}
        </p>

        {textField('addressLine', L.addressLine, 'street-address')}
        {textField('addressLine2', L.addressLine2, 'address-line2')}
        {textField('zipCode', L.zipCode, 'postal-code', 'numeric')}

        <div className="flex flex-col gap-2 rounded-md border border-border p-3">
          <p className="text-sm font-semibold text-foreground">{L.pinTitle}</p>
          <p id={fieldId('pin-helper')} className="text-sm text-muted-foreground">
            {L.pinHelper}
          </p>
          <div className="grid grid-cols-2 gap-3">
            {coordinateField('latitude', L.latitude)}
            {coordinateField('longitude', L.longitude)}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" size="sm" onClick={locateMe} disabled={geo.kind === 'busy'}>
              {geo.kind === 'busy' ? L.locating : L.useMyLocation}
            </Button>
            {pinUrl ? (
              <a href={pinUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-primary underline">
                {L.checkPin}
              </a>
            ) : null}
            {latitude || longitude ? (
              <Button type="button" variant="ghost" size="sm" onClick={clearPin}>
                {L.clearPin}
              </Button>
            ) : null}
          </div>
          {geo.kind === 'error' ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {geo.text}
            </p>
          ) : geo.kind === 'ok' ? (
            <p role="status" className="text-sm text-muted-foreground">
              {L.located}
            </p>
          ) : null}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <Label htmlFor={fieldId('description')} className="text-sm font-semibold text-foreground">
          {esPR.owner.form.descriptionLabel}
        </Label>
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

      <CuisinePicker
        legend={esPR.owner.form.cuisineLabel}
        helper={esPR.owner.form.cuisineHelper}
        legendClassName="text-sm font-semibold text-foreground"
        value={cuisineTypes}
        onChange={(next) => setValue('cuisineTypes', next, { shouldDirty: true, shouldValidate: true })}
        error={errors.cuisineTypes?.message}
      />

      <fieldset className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={fieldId('tipPolicy')} className="text-sm font-semibold text-foreground">
            {esPR.owner.form.tipPolicyLabel}
          </Label>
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
          <p id={fieldId('tipPolicy-helper')} className="text-sm text-muted-foreground">
            {esPR.owner.form.tipPolicyHelper}
          </p>
          {errorText('tipPolicy')}
        </div>
        <TipPolicyPreview tipPolicy={tipPolicy} tipNote={tipNote} />
      </fieldset>

      <div className="flex flex-col gap-1">
        <Label htmlFor={fieldId('tipNote')} className="text-sm font-semibold text-foreground">
          {esPR.owner.form.tipNoteLabel}
        </Label>
        <p id={fieldId('tipNote-helper')} className="text-sm text-muted-foreground">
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
          <input id={fieldId('isListed')} type="checkbox" className="size-5 accent-primary" {...register('isListed')} />
          <Label htmlFor={fieldId('isListed')} className="text-sm font-semibold text-foreground">
            {esPR.owner.form.isListedLabel}
          </Label>
        </div>
      ) : null}

      {serverError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {serverError}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-green-700">
          {esPR.owner.form.saved}
        </p>
      ) : null}

      <Button type="submit" disabled={isSubmitting} className="self-start">
        {isSubmitting
          ? esPR.owner.form.submitting
          : props.mode === 'create'
            ? esPR.owner.form.createSubmit
            : esPR.owner.form.saveSubmit}
      </Button>
    </form>
  );
}
