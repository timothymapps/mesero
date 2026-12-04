// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, initialsOf } from './Avatar';

describe('Avatar', () => {
  afterEach(() => cleanup());

  it('renders the image with the name as alt when src is set', () => {
    const { container } = render(<Avatar src="https://cdn.example.com/logo.png" name="La Fonda" />);
    const img = screen.getByRole('img', { name: 'La Fonda' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/logo.png');
    expect(img).toHaveAttribute('alt', 'La Fonda');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(img).toHaveAttribute('width', '40');
    expect(img).toHaveAttribute('height', '40');
    expect(img).toHaveClass('rounded-full');
    expect(container.textContent).toBe('');
  });

  it('renders initials with an aria-label when src is null', () => {
    render(<Avatar src={null} name="La Fonda" />);
    const box = screen.getByRole('img', { name: 'La Fonda' });
    expect(box.tagName).toBe('SPAN');
    expect(box).toHaveTextContent('LF');
    expect(box).toHaveStyle({ width: '40px', height: '40px' });
    expect(box.querySelector('img')).toBeNull();
  });

  it('falls back to initials after the image fails to load', () => {
    render(<Avatar src="https://cdn.example.com/broken.png" name="Café Verde" size={48} shape="square" />);
    fireEvent.error(screen.getByRole('img', { name: 'Café Verde' }));
    const box = screen.getByRole('img', { name: 'Café Verde' });
    expect(box.tagName).toBe('SPAN');
    expect(box).toHaveTextContent('CV');
    expect(box).toHaveClass('rounded-lg');
    expect(box).toHaveStyle({ width: '48px', height: '48px' });
  });

  it('tries a new src after the previous one failed', () => {
    const { rerender } = render(<Avatar src="https://cdn.example.com/broken.png" name="Mar y Sol" />);
    fireEvent.error(screen.getByRole('img', { name: 'Mar y Sol' }));
    rerender(<Avatar src="https://cdn.example.com/fixed.png" name="Mar y Sol" />);
    expect(screen.getByRole('img', { name: 'Mar y Sol' })).toHaveAttribute('src', 'https://cdn.example.com/fixed.png');
  });
});

describe('initialsOf', () => {
  it('uses the first letter of up to two words, uppercased', () => {
    expect(initialsOf('la fonda')).toBe('LF');
    expect(initialsOf('  Casa   de   Pepe  ')).toBe('CD');
    expect(initialsOf('Bistró')).toBe('B');
    expect(initialsOf('')).toBe('?');
  });
});
