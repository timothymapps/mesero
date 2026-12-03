// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardLayout from './layout';

vi.mock('lib/session', () => ({ requireUser: vi.fn(async () => ({ id: 'u1' })) }));
vi.mock('lib/terms', () => ({ requireTermsAccepted: vi.fn(async () => undefined) }));
vi.mock('lib/env', () => ({ env: () => ({ SUBSCRIPTION_REQUIRED: false }) }));

describe('DashboardLayout navigation', () => {
  afterEach(() => cleanup());

  it('links "Mis turnos" to /me', async () => {
    render(await DashboardLayout({ children: <p>contenido</p> }));
    expect(screen.getByRole('link', { name: 'Mis turnos' })).toHaveAttribute('href', '/me');
  });
});
