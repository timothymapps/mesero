// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { HowToGetThere } from './HowToGetThere';

const W = esPR.location.worker;
const base = { townCode: 'PONCE', addressLine: null, addressLine2: null, zipCode: null, latitude: null, longitude: null };

describe('HowToGetThere (T1500)', () => {
  afterEach(() => cleanup());

  it('pin only: "Abrir en mapas" with the coordinates, opened in a new tab', () => {
    render(<HowToGetThere location={{ ...base, latitude: 18.0119, longitude: -66.6141 }} />);
    expect(screen.getByText(W.title)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: new RegExp(W.openInMaps) });
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=18.011900,-66.614100');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('address only: the address text and a link built from it', () => {
    render(<HowToGetThere location={{ ...base, addressLine: 'Calle Comercio 5', zipCode: '00731' }} />);
    expect(screen.getByText('Calle Comercio 5, Ponce, PR 00731')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: new RegExp(W.openInMaps) }).getAttribute('href')).toContain('Calle%20Comercio%205');
  });

  it('nothing to show: renders nothing', () => {
    const { container } = render(<HowToGetThere location={base} />);
    expect(container).toBeEmptyDOMElement();
  });
});
