// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOWN_CODES } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import TownMap from './TownMap';
import { PR_MUNICIPIO_PATHS } from './pr-map';

const P = esPR.me.profile;

describe('TownMap (Pueblos donde trabajas)', () => {
  afterEach(() => cleanup());

  it('has a shape for every one of the 78 town codes, and nothing else', () => {
    expect(Object.keys(PR_MUNICIPIO_PATHS).sort()).toEqual([...TOWN_CODES].sort());
    expect(TOWN_CODES).toHaveLength(78);
    for (const d of Object.values(PR_MUNICIPIO_PATHS)) expect(d).toMatch(/^M[\d. L]+Z/);
  });

  it('marks selected towns and toggles on click', () => {
    const onToggle = vi.fn();
    render(<TownMap selected={['SAN_JUAN']} onToggle={onToggle} />);
    const map = screen.getByRole('group', { name: P.townsMapLabel });
    expect(within(map).getByRole('checkbox', { name: 'San Juan' })).toHaveAttribute('aria-checked', 'true');
    expect(within(map).getByRole('checkbox', { name: 'Ponce' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(within(map).getByRole('checkbox', { name: 'Ponce' }));
    expect(onToggle).toHaveBeenCalledWith('PONCE');
  });

  it('toggles with Space and Enter for keyboard users', () => {
    const onToggle = vi.fn();
    render(<TownMap selected={[]} onToggle={onToggle} />);
    const town = screen.getByRole('checkbox', { name: 'Mayagüez' });
    fireEvent.keyDown(town, { key: ' ' });
    fireEvent.keyDown(town, { key: 'Enter' });
    fireEvent.keyDown(town, { key: 'a' });
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('shows how many towns are marked', () => {
    render(<TownMap selected={['SAN_JUAN', 'CAROLINA']} onToggle={() => {}} />);
    expect(screen.getByText('2 pueblos marcados')).toBeInTheDocument();
  });
});
