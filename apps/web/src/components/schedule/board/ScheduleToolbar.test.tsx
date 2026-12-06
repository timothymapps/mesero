// @vitest-environment jsdom
// T1503: week navigation stops at the last week that starts inside the 3-month horizon.
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { esPR } from '@mesero/ui/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScheduleToolbar, type ScheduleToolbarProps } from './ScheduleToolbar';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const copy = esPR.owner.schedule;

function renderToolbar(overrides: Partial<ScheduleToolbarProps> = {}) {
  const props: ScheduleToolbarProps = {
    basePath: '/schedule/r1',
    weekStart: '2027-02-22',
    currentWeekStart: '2026-12-07',
    horizonDate: '2027-03-05',
    roles: [],
    role: null,
    onRole: vi.fn(),
    view: 'week',
    onView: vi.fn(),
    showViewToggle: false,
    busy: false,
    onNew: vi.fn(),
    onPublish: vi.fn(),
    onCopy: vi.fn(),
    suggestDisabled: false,
    onSuggest: vi.fn(),
    ...overrides,
  };
  return render(<ScheduleToolbar {...props} />);
}

describe('ScheduleToolbar horizon (T1503)', () => {
  it('links to the next week while it starts inside the horizon', () => {
    renderToolbar({ weekStart: '2027-02-22', horizonDate: '2027-03-05' });
    // The week of Mar 1 starts on Monday Mar 1, which is before Mar 5.
    expect(screen.getByRole('link', { name: copy.nextWeek })).toHaveAttribute('href', '/schedule/r1?week=2027-03-01');
  });

  it('stops at the last week inside the horizon: the next Monday past the horizon is not a link', () => {
    renderToolbar({ weekStart: '2027-03-01', horizonDate: '2027-03-05' });
    const next = screen.getByLabelText(copy.nextWeek);
    expect(next.tagName).toBe('SPAN');
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveAttribute('title', copy.horizonLimit);
    expect(screen.queryByRole('link', { name: copy.nextWeek })).toBeNull();
    // Going back is always allowed.
    expect(screen.getByRole('link', { name: copy.prevWeek })).toHaveAttribute('href', '/schedule/r1?week=2027-02-22');
  });

  it('a Monday that is exactly the horizon day still counts as inside', () => {
    renderToolbar({ weekStart: '2027-02-22', horizonDate: '2027-03-01' });
    expect(screen.getByRole('link', { name: copy.nextWeek })).toBeInTheDocument();
  });
});
