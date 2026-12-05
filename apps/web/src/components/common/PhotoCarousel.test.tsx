// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PhotoCarousel } from './PhotoCarousel';

const PHOTOS = [
  { src: 'https://img.test/1.webp', alt: 'Foto 1 de Sofía T.' },
  { src: 'https://img.test/2.webp', alt: 'Foto 2 de Sofía T.' },
  { src: 'https://img.test/3.webp', alt: 'Foto 3 de Sofía T.' },
];

const status = () => screen.getByText(/^Foto \d de \d$/);
const visibleAlt = () => screen.getByRole('img').getAttribute('alt');

describe('PhotoCarousel (T1702)', () => {
  afterEach(() => cleanup());

  it('labels the region, gives every photo alt text and announces "Foto 1 de 3" politely', () => {
    render(<PhotoCarousel photos={PHOTOS} name="Sofía T." />);
    expect(screen.getByRole('region', { name: 'Fotos de Sofía T.' })).toHaveAttribute('aria-roledescription', 'carrusel');
    // Only the current slide is exposed; the others are aria-hidden but still carry alt text.
    expect(visibleAlt()).toBe('Foto 1 de Sofía T.');
    expect(document.querySelectorAll('img[alt]')).toHaveLength(3);
    expect(status()).toHaveTextContent('Foto 1 de 3');
    expect(status()).toHaveAttribute('aria-live', 'polite');
  });

  it('arrows move between photos, stop at the ends, and announce "Foto 2 de 3"', async () => {
    const user = userEvent.setup();
    render(<PhotoCarousel photos={PHOTOS} name="Sofía T." />);
    const prev = screen.getByRole('button', { name: 'Foto anterior' });
    const next = screen.getByRole('button', { name: 'Foto siguiente' });
    expect(prev).toBeDisabled();
    await user.click(next);
    expect(status()).toHaveTextContent('Foto 2 de 3');
    expect(visibleAlt()).toBe('Foto 2 de Sofía T.');
    await user.click(next);
    expect(next).toBeDisabled();
    await user.click(prev);
    expect(status()).toHaveTextContent('Foto 2 de 3');
  });

  it('dots jump to a photo and mark the current one', async () => {
    const user = userEvent.setup();
    render(<PhotoCarousel photos={PHOTOS} name="Sofía T." />);
    await user.click(screen.getByRole('button', { name: 'Ver foto 3' }));
    expect(status()).toHaveTextContent('Foto 3 de 3');
    expect(screen.getByRole('button', { name: 'Ver foto 3' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Ver foto 1' })).not.toHaveAttribute('aria-current');
  });

  it('←/→ on the focused carousel move the photo and do not reach the page', async () => {
    const user = userEvent.setup();
    let pageKeys = 0;
    render(
      <div onKeyDown={() => (pageKeys += 1)}>
        <PhotoCarousel photos={PHOTOS} name="Sofía T." />
      </div>,
    );
    screen.getByRole('region').focus();
    await user.keyboard('{ArrowRight}');
    expect(status()).toHaveTextContent('Foto 2 de 3');
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(status()).toHaveTextContent('Foto 3 de 3');
    await user.keyboard('{ArrowLeft}');
    expect(status()).toHaveTextContent('Foto 2 de 3');
    expect(pageKeys).toBe(0);
  });

  it('a pointer swipe moves the photo; a short drag does not', () => {
    render(<PhotoCarousel photos={PHOTOS} name="Sofía T." />);
    const region = screen.getByRole('region');
    fireEvent.pointerDown(region, { pointerId: 1, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(region, { pointerId: 1, clientX: 120, clientY: 110 });
    expect(status()).toHaveTextContent('Foto 2 de 3');
    fireEvent.pointerDown(region, { pointerId: 2, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(region, { pointerId: 2, clientX: 280, clientY: 100 });
    expect(status()).toHaveTextContent('Foto 2 de 3');
    fireEvent.pointerDown(region, { pointerId: 3, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(region, { pointerId: 3, clientX: 300, clientY: 100 });
    expect(status()).toHaveTextContent('Foto 1 de 3');
  });

  it('one photo: no arrows or dots; no photo: initials instead of an image', () => {
    const { rerender } = render(<PhotoCarousel photos={PHOTOS.slice(0, 1)} name="Sofía T." />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(visibleAlt()).toBe('Foto 1 de Sofía T.');
    rerender(<PhotoCarousel photos={[]} name="Sofía T." />);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Sofía T.' })).toHaveTextContent('ST');
  });
});
