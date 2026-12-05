// @vitest-environment jsdom
// T1703: "Tipo de cocina" in Buscar personal. A plain GET form; the select is named `cuisine`.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { CuisineType } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { FindStaffFilters } from './FindStaffFilters';
import type { FilterValues } from './query';

const EMPTY: FilterValues = { positionCode: '', townCode: '', minRating: '', q: '', cuisine: '', day: '', start: '', end: '' };

describe('FindStaffFilters cuisine select (T1703)', () => {
  afterEach(() => cleanup());

  it('offers every cuisine, optional, with the Spanish labels', () => {
    render(<FindStaffFilters action="/find-staff/r1" values={EMPTY} />);
    const select = screen.getByLabelText(esPR.owner.findStaff.cuisine) as HTMLSelectElement;
    expect(select.name).toBe('cuisine');
    const options = within(select).getAllByRole('option');
    expect(options[0]).toHaveTextContent(esPR.owner.findStaff.anyCuisine);
    expect(options.slice(1).map((o) => (o as HTMLOptionElement).value)).toEqual([...CuisineType.options]);
    expect(select.value).toBe('');
  });

  it('keeps the applied cuisine selected', () => {
    render(<FindStaffFilters action="/find-staff/r1" values={{ ...EMPTY, cuisine: 'BAR' }} />);
    expect((screen.getByLabelText(esPR.owner.findStaff.cuisine) as HTMLSelectElement).value).toBe('BAR');
  });
});
