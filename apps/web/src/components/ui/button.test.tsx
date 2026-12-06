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

  // Micro-interactions (T1812): every enabled button presses, but only while the visitor allows motion; a disabled
  // button has no press and no transition at all.
  it('presses to 98% on active, only under motion-safe and only when enabled', () => {
    render(<Button>Guardar</Button>);
    const button = screen.getByRole('button', { name: 'Guardar' });
    expect(button).toHaveClass('transition-motion-control', 'motion-safe:enabled:active:scale-[0.98]');
  });

  it('a disabled button has no press and no transition', () => {
    render(<Button disabled>Guardar</Button>);
    const button = screen.getByRole('button', { name: 'Guardar' });
    expect(button).toBeDisabled();
    expect(button).toHaveClass('disabled:transition-none', 'disabled:pointer-events-none');
    // The press only applies while enabled, so the disabled element never scales.
    expect(button.className).not.toMatch(/(^|\s)active:scale-\[0\.98\]/);
  });
});
