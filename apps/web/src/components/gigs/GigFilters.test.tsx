// @vitest-environment jsdom
// T1703: "Tipo de cocina" on the gig board. A plain GET form: one select, named `cuisine`.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { CuisineType } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { GigFilters } from './GigFilters';

const EMPTY = { town: '', position: '', date: '', minRate: '', tips: '', cuisine: '' };

describe('GigFilters cuisine select (T1703)', () => {
  afterEach(() => cleanup());

  it('offers every cuisine with its Spanish label, after "Cualquier tipo de cocina"', () => {
    const { container } = render(<GigFilters action="/gigs" values={EMPTY} />);
    const select = screen.getByLabelText(esPR.gigs.cuisine) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.name).toBe('cuisine');
    const options = within(select).getAllByRole('option');
    expect(options[0]).toHaveTextContent(esPR.gigs.anyCuisine);
    expect(options.slice(1).map((o) => (o as HTMLOptionElement).value)).toEqual([...CuisineType.options]);
    expect(options[1]).toHaveTextContent('Comida criolla');
    expect(container.querySelectorAll('select[name="cuisine"]')).toHaveLength(1);
  });

  it('keeps the applied cuisine selected when the page re-renders with it', () => {
    render(<GigFilters action="/gigs" values={{ ...EMPTY, cuisine: 'MARISCOS' }} />);
    expect((screen.getByLabelText(esPR.gigs.cuisine) as HTMLSelectElement).value).toBe('MARISCOS');
  });
});
