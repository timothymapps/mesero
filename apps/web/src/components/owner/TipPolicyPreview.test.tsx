// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TipPolicyPreview } from './TipPolicyPreview';

describe('TipPolicyPreview', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the pooled policy label, body and public note', () => {
    render(<TipPolicyPreview tipPolicy="POOLED" tipNote="Se reparte cada viernes" />);
    expect(screen.getByText('Así lo verán los trabajadores')).toBeInTheDocument();
    expect(screen.getByText('Pozo común')).toBeInTheDocument();
    expect(screen.getByText('Las propinas se reparten entre el equipo del turno.')).toBeInTheDocument();
    expect(screen.getByText('Se reparte cada viernes')).toBeInTheDocument();
  });

  it('shows the no-tips label and omits the note when empty', () => {
    render(<TipPolicyPreview tipPolicy="NONE" tipNote="   " />);
    expect(screen.getByText('Sin propinas')).toBeInTheDocument();
    expect(screen.queryByText('Se reparte cada viernes')).not.toBeInTheDocument();
  });

  it('switches to the individual label', () => {
    render(<TipPolicyPreview tipPolicy="INDIVIDUAL" />);
    expect(screen.getByText('Propinas individuales')).toBeInTheDocument();
  });
});
