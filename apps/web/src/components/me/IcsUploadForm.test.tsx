// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IcsUploadForm } from './IcsUploadForm';

const mocks = vi.hoisted(() => ({ importIcs: vi.fn(), deleteImport: vi.fn() }));

vi.mock('./actions', () => ({
  importIcs: mocks.importIcs,
  deleteImport: mocks.deleteImport,
}));

const PRIVACY = 'Solo guardamos cuándo estás ocupado, nunca los detalles.';

function icsFile(name = 'cal.ics', size?: number): File {
  const content = size ? new Uint8Array(size) : 'BEGIN:VCALENDAR\nEND:VCALENDAR';
  return new File([content], name, { type: 'text/calendar' });
}

describe('IcsUploadForm', () => {
  beforeEach(() => {
    mocks.importIcs.mockReset();
    mocks.deleteImport.mockReset();
    mocks.importIcs.mockResolvedValue({
      ok: true,
      data: { blockCount: 3, rangeStart: null, rangeEnd: null },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the privacy sentence above the form', () => {
    render(<IcsUploadForm />);

    expect(screen.getByText(PRIVACY)).toBeInTheDocument();
  });

  it('posts the file as FormData to the Server Action', async () => {
    const user = userEvent.setup();
    render(<IcsUploadForm />);

    await user.upload(screen.getByLabelText('Archivo .ics'), icsFile('turnos.ics'));
    await user.click(screen.getByRole('button', { name: 'Subir calendario' }));

    expect(mocks.importIcs).toHaveBeenCalledTimes(1);
    const sent = mocks.importIcs.mock.calls[0]?.[0] as FormData;
    expect(sent).toBeInstanceOf(FormData);
    expect((sent.get('file') as File).name).toBe('turnos.ics');
    expect(await screen.findByRole('status')).toHaveTextContent('Bloques importados: 3');
  });

  it('shows the Spanish error when the upload fails', async () => {
    const user = userEvent.setup();
    mocks.importIcs.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    render(<IcsUploadForm />);

    await user.upload(screen.getByLabelText('Archivo .ics'), icsFile());
    await user.click(screen.getByRole('button', { name: 'Subir calendario' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El calendario no está disponible ahora. Intenta de nuevo en unos minutos.',
    );
  });

  it('rejects a file over 1 MB before calling the Server Action', async () => {
    const user = userEvent.setup();
    render(<IcsUploadForm />);

    await user.upload(screen.getByLabelText('Archivo .ics'), icsFile('grande.ics', 1024 * 1024 + 1));
    await user.click(screen.getByRole('button', { name: 'Subir calendario' }));

    expect(mocks.importIcs).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo es demasiado grande (máximo 1 MB).');
  });

  it('asks for a file when none is selected', async () => {
    const user = userEvent.setup();
    render(<IcsUploadForm />);

    await user.click(screen.getByRole('button', { name: 'Subir calendario' }));

    expect(mocks.importIcs).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Selecciona un archivo .ics.');
  });
});
