// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import PageHeader from './PageHeader';

describe('PageHeader (T1204)', () => {
  afterEach(() => cleanup());

  it('renders the title as the page h1 with the display face', () => {
    render(<PageHeader title="Mis restaurantes" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Mis restaurantes' })).toHaveClass('font-display');
  });

  it('renders the subtitle and the primary action when given', () => {
    render(<PageHeader title="Equipo" subtitle="Invita a tu equipo." action={<a href="/x">Invitar</a>} />);
    expect(screen.getByText('Invita a tu equipo.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invitar' })).toHaveAttribute('href', '/x');
  });

  it('omits the subtitle and action slots when not given', () => {
    const { container } = render(<PageHeader title="Perfil" />);
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(screen.getByRole('heading', { level: 1 }).parentElement?.parentElement?.childElementCount).toBe(1);
  });
});
