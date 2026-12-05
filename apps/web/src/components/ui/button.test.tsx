// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, buttonVariants } from './button';

describe('Button', () => {
  afterEach(() => cleanup());

  it.each([
    ['default', 'bg-primary', 'text-primary-foreground', 'hover:bg-primary-hover'],
    ['marketing', 'bg-marketing', 'text-marketing-foreground', 'hover:bg-marketing-hover'],
    ['outline', 'border-ink', 'text-ink', 'bg-card'],
    ['destructive', 'bg-destructive', 'text-destructive-foreground', 'hover:bg-destructive-hover'],
  ] as const)('variant %s uses the brand tokens', (variant, ...classes) => {
    render(<Button variant={variant}>Guardar</Button>);
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveClass(...classes);
  });

  it('defaults to the cobalt app button, 48 px tall, type="button"', () => {
    render(<Button>Continuar</Button>);
    const button = screen.getByRole('button', { name: 'Continuar' });
    expect(button).toHaveClass('bg-primary', 'min-h-control', 'rounded-control');
    expect(button).toHaveAttribute('type', 'button');
  });

  it('keeps an explicit submit type and merges caller classes', () => {
    render(
      <Button type="submit" className="w-full">
        Enviar
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Enviar' });
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveClass('w-full');
  });

  it('renders its child as the element with asChild (links styled as buttons)', () => {
    render(
      <Button asChild variant="marketing">
        <a href="/login">Busco personal</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Busco personal' });
    expect(link).toHaveClass('bg-marketing');
    expect(link).not.toHaveAttribute('type');
  });

  it('destructive-soft is the lighter red (Cancelado pair), distinct from solid destructive', () => {
    const soft = buttonVariants({ variant: 'destructive-soft' });
    expect(soft).toContain('bg-status-cancelled');
    expect(soft).toContain('text-status-cancelled-foreground');
    expect(soft).not.toContain('bg-destructive ');
    expect(buttonVariants({ variant: 'destructive' })).toContain('bg-destructive');
  });

  it('only the destructive variants are red among the app buttons', () => {
    expect(buttonVariants({ variant: 'default' })).not.toMatch(/destructive|marketing/);
    expect(buttonVariants({ variant: 'outline' })).not.toMatch(/destructive|marketing/);
  });
});
