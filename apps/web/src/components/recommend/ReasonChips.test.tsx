// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReasonChips } from './ReasonChips';

describe('ReasonChips', () => {
  afterEach(() => cleanup());

  it('renders the Spanish label of each known key, in order', () => {
    render(<ReasonChips reasons={['matching.reason.available', 'matching.reason.urgent']} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Disponible', 'Urgente']);
  });

  it('renders the cuisine line of the reader side, naming the cuisine (T1703)', () => {
    render(<ReasonChips reasons={['matching.reason.cuisine_worker.CRIOLLA', 'matching.reason.cuisine_restaurant.BAR']} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Comida criolla, como tu experiencia', 'Conoce la coctelería']);
  });

  it('never renders an unknown key or free text', () => {
    const { container } = render(<ReasonChips reasons={['matching.reason.made_up', 'free text']} />);
    expect(container).toBeEmptyDOMElement();
  });
});
