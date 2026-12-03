// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TERMS_VERSION } from 'constants/legal';
import { LegalDocument, parseLegalMarkdown } from './LegalDocument';

const SOURCE = `
## Texto de prueba

Primer párrafo con **negrita** dentro.
Continúa la misma línea.

1. **Uno**
Cuerpo del punto uno.

* Elemento A
* Elemento B

### Sección

<script>alert(1)</script>
`;

describe('LegalDocument (T212)', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders headings, bold text and lists', () => {
    const { container } = render(<LegalDocument title="Mi título" markdown={SOURCE} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Mi título' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Texto de prueba' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Sección' })).toBeInTheDocument();
    expect(container.querySelector('strong')).toHaveTextContent('negrita');
    expect(screen.getByText('Continúa la misma línea.', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Uno',
      'Elemento A',
      'Elemento B',
    ]);
    expect(container.querySelector('ol')).toHaveAttribute('start', '1');
  });

  it('renders HTML in the source as literal text, never as an element', () => {
    const { container } = render(<LegalDocument title="T" markdown={SOURCE} />);

    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('shows the preliminary notice and the terms version', () => {
    render(<LegalDocument title="T" markdown="Hola" />);

    expect(
      screen.getByText('Versión preliminar: este texto será revisado por asesoría legal.'),
    ).toBeInTheDocument();
    expect(screen.getByText(`Versión de los textos: ${TERMS_VERSION}`)).toBeInTheDocument();
  });

  it('keeps unbalanced markers and unknown syntax as plain text', () => {
    const blocks = parseLegalMarkdown('Texto **sin cierre\n#### Cuatro');

    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'Texto **sin cierre #### Cuatro' },
    ]);
  });
});
