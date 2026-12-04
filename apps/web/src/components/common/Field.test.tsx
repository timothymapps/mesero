// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Input } from 'components/ui/input';
import { Field } from './Field';

describe('Field', () => {
  afterEach(() => cleanup());

  it('labels the control and links help text with aria-describedby', () => {
    render(
      <Field id="town" label="Pueblo" help="Ej. Santurce">
        {(control) => <Input {...control} />}
      </Field>,
    );
    const input = screen.getByLabelText('Pueblo');
    expect(input).toHaveAccessibleDescription('Ej. Santurce');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveClass('min-h-control');
  });

  it('links the error as well and marks the control invalid', () => {
    render(
      <Field id="town" label="Pueblo" help="Ej. Santurce" error="Escribe el pueblo.">
        {(control) => <Input {...control} />}
      </Field>,
    );
    const input = screen.getByLabelText('Pueblo');
    expect(input).toHaveAttribute('aria-describedby', 'town-help town-error');
    expect(input).toHaveAccessibleDescription('Ej. Santurce Escribe el pueblo.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});
