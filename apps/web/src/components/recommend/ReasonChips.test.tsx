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

  it('never renders an unknown key or free text', () => {
    const { container } = render(<ReasonChips reasons={['matching.reason.made_up', 'free text']} />);
    expect(container).toBeEmptyDOMElement();
  });
});
