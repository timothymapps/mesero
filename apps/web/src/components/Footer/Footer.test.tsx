// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Footer from './index';

describe('footer (T1202)', () => {
  afterEach(() => cleanup());

  it('keeps the existing legal links and their destinations', () => {
    render(<Footer />);
    const legal = screen.getByRole('navigation', { name: 'Términos' });
    expect(legal).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Términos' })).toHaveAttribute('href', '/terminos');
    expect(screen.getByRole('link', { name: 'Privacidad' })).toHaveAttribute('href', '/privacidad');
  });

  it('shows the rights line with the brand name', () => {
    render(<Footer />);
    expect(screen.getByText(/MeseroPR\. Todos los derechos reservados\./)).toBeInTheDocument();
  });

  it('sits on the warm cream band', () => {
    const { container } = render(<Footer />);
    expect(container.querySelector('footer')).toHaveClass('bg-warm');
  });
});
