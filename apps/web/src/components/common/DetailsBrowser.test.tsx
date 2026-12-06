// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  respondToApplicationAction: vi.fn(async () => ({ ok: true })),
  createOfferAction: vi.fn(async () => ({ ok: true })),
  applyToPostingAction: vi.fn(async () => ({ ok: true })),
}));
vi.mock('components/offers/owner-actions', () => ({
  respondToApplicationAction: actions.respondToApplicationAction,
  createOfferAction: actions.createOfferAction,
}));
vi.mock('components/offers/worker-actions', () => ({ applyToPostingAction: actions.applyToPostingAction, respondToOfferAction: vi.fn() }));

import { ApplyButton } from 'components/offers/ApplyButton';
import { OfferResponseButtons } from 'components/offers/OfferResponseButtons';
import { OfferWorkerControl } from 'components/offers/OfferWorkerControl';
import { DetailsBrowser, ViewDetailsButton, type DetailEntry } from './DetailsBrowser';
import { WorkerDetails } from './ProfileDetails';

const worker = (id: string, name: string, photos = 2): DetailEntry => ({
  id,
  title: name,
  content: (
    <WorkerDetails
      name={name}
      photoUrl={photos > 0 ? `https://img.test/${id}-0.webp` : null}
      galleryUrls={Array.from({ length: Math.max(photos - 1, 0) }, (_, i) => `https://img.test/${id}-${i + 1}.webp`)}
      ratingAvg={4.8}
      ratingCount={12}
      positions={['SERVER']}
      cuisineTypes={['CRIOLLA', 'MARISCOS', 'BAR', 'FUSION']}
      bio="Cinco años en mesas."
    />
  ),
  actions: <OfferResponseButtons variant="owner" offerId={`offer-${id}`} restaurantId="r1" />,
});

const ENTRIES = [worker('a', 'Ana R.'), worker('b', 'Beto C.'), worker('c', 'Carla M.')];

function List({ entries = ENTRIES }: { entries?: DetailEntry[] }) {
  return (
    <DetailsBrowser entries={entries}>
      <ul>
        {entries.map((e) => (
          <li key={e.id}>
            <article>
              <h3>{e.title}</h3>
              <ViewDetailsButton id={e.id} name={e.title} />
            </article>
          </li>
        ))}
      </ul>
    </DetailsBrowser>
  );
}

const sheet = () => screen.getByRole('dialog');
const body = () => screen.getByTestId('profile-sheet-body');
const swipe = (el: Element, from: number, to: number, pointerId = 1) => {
  fireEvent.pointerDown(el, { pointerId, clientX: from, clientY: 200, button: 0, pointerType: 'touch' });
  fireEvent.pointerUp(el, { pointerId, clientX: to, clientY: 205, pointerType: 'touch' });
};

describe('DetailsBrowser + ProfileSheet: "Ver detalles" (T1702)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/offers/r1?filtro=1');
    Object.values(actions).forEach((fn) => fn.mockClear());
  });
  afterEach(() => cleanup());

  it('E41: "Ver detalles" opens the item, keeps the other query params in the URL, and shows the full profile', async () => {
    const user = userEvent.setup();
    render(<List />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ver detalles de Beto C.' }));
    expect(window.location.search).toBe('?filtro=1&detalle=b');
    const dialog = sheet();
    expect(within(dialog).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    expect(within(dialog).getByText('2 de 3')).toBeInTheDocument();
    // Every cuisine chip in the sheet (cards show 2 + N), and "Sobre mí".
    for (const label of ['Comida criolla', 'Mariscos', 'Bar y coctelería', 'Fusión']) expect(within(dialog).getByText(label)).toBeInTheDocument();
    expect(within(dialog).getByText('Sobre mí')).toBeInTheDocument();
    expect(within(dialog).getByRole('region', { name: 'Fotos de Beto C.' })).toBeInTheDocument();
  });

  it('E41: ?detalle=<id> in the URL opens that item (reload, back/forward); an unknown id opens nothing', () => {
    window.history.replaceState(null, '', '/offers/r1?detalle=c');
    render(<List />);
    expect(within(sheet()).getByRole('heading', { name: 'Carla M.' })).toBeInTheDocument();
    cleanup();
    window.history.replaceState(null, '', '/offers/r1?detalle=nadie');
    render(<List />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('E41: back/forward (popstate) follow the URL', () => {
    render(<List />);
    act(() => {
      window.history.pushState(null, '', '/offers/r1?detalle=a');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(within(sheet()).getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    act(() => {
      window.history.replaceState(null, '', '/offers/r1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('E41: Anterior / Siguiente move through the list, are disabled at the ends, and update ?detalle', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    const prev = () => within(sheet()).getByRole('button', { name: 'Anterior' });
    const next = () => within(sheet()).getByRole('button', { name: 'Siguiente' });
    expect(prev()).toBeDisabled();
    await user.click(next());
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    expect(window.location.search).toBe('?detalle=b');
    await user.click(next());
    expect(within(sheet()).getByText('3 de 3')).toBeInTheDocument();
    expect(next()).toBeDisabled();
    await user.click(prev());
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
  });

  it('E41: items move only within their group (the applicants of one posting)', async () => {
    const user = userEvent.setup();
    const grouped = [
      { ...worker('a', 'Ana R.'), group: 'p1' },
      { ...worker('b', 'Beto C.'), group: 'p2' },
      { ...worker('c', 'Carla M.'), group: 'p1' },
    ];
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List entries={grouped} />);
    expect(within(sheet()).getByText('1 de 2')).toBeInTheDocument();
    await user.click(within(sheet()).getByRole('button', { name: 'Siguiente' }));
    expect(within(sheet()).getByRole('heading', { name: 'Carla M.' })).toBeInTheDocument();
  });

  it('E41: a swipe on the sheet moves to the next / previous item; a swipe on the photos only changes the photo', () => {
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    swipe(body(), 320, 80);
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    swipe(body(), 80, 320, 2);
    expect(within(sheet()).getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();

    const carousel = within(sheet()).getByRole('region', { name: 'Fotos de Ana R.' });
    swipe(carousel, 320, 80, 3);
    expect(within(sheet()).getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(within(carousel).getByText('Foto 2 de 2')).toBeInTheDocument();
  });

  it('E41: no swipe decides: swipes anywhere (body, photos, over Aceptar/Rechazar) never call the action', async () => {
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    const accept = within(sheet()).getByRole('button', { name: 'Aceptar' });
    const decline = within(sheet()).getByRole('button', { name: 'Rechazar' });
    swipe(body(), 320, 80, 1);
    swipe(body(), 80, 320, 2);
    swipe(within(sheet()).getByRole('region', { name: /^Fotos de/ }), 320, 80, 3);
    // A swipe that starts on a decision button and ends on the other one, plus the click the browser may send.
    const acceptNow = within(sheet()).getByRole('button', { name: 'Aceptar' });
    fireEvent.pointerDown(acceptNow, { pointerId: 4, clientX: 320, clientY: 600, pointerType: 'touch' });
    fireEvent.pointerUp(within(sheet()).getByRole('button', { name: 'Rechazar' }), { pointerId: 4, clientX: 60, clientY: 600, pointerType: 'touch' });
    // A swipe across the body that ends on a button: its trailing click is swallowed.
    fireEvent.pointerDown(body(), { pointerId: 5, clientX: 320, clientY: 300, pointerType: 'mouse', button: 0 });
    fireEvent.pointerUp(body(), { pointerId: 5, clientX: 60, clientY: 300, pointerType: 'mouse' });
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Aceptar' }));
    await act(async () => {});
    expect(accept).toBeDefined();
    expect(decline).toBeDefined();
    expect(actions.respondToApplicationAction).not.toHaveBeenCalled();
  });

  it('E41: the decision buttons in the sheet call the existing actions (Aceptar, Ofrecer turno, Aplicar)', async () => {
    const user = userEvent.setup();
    const entries: DetailEntry[] = [
      worker('a', 'Ana R.'),
      {
        id: 'b',
        title: 'Beto C.',
        content: <p>Beto</p>,
        actions: <OfferWorkerControl restaurantId="r1" workerUserId="u-b" postings={[{ id: 'p1', label: 'Mesero · lunes' }]} />,
      },
      { id: 'g', title: 'Mesero · La Fonda', content: <p>Gig</p>, actions: <ApplyButton postingId="g1" /> },
    ];
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List entries={entries} />);

    await user.click(within(sheet()).getByRole('button', { name: 'Aceptar' }));
    await waitFor(() => expect(actions.respondToApplicationAction).toHaveBeenCalledTimes(1));
    const form = actions.respondToApplicationAction.mock.calls[0] as unknown as [unknown, FormData];
    expect(form[1].get('offerId')).toBe('offer-a');
    expect(form[1].get('action')).toBe('ACCEPT');

    await user.click(within(sheet()).getByRole('button', { name: 'Siguiente' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Ofrecer turno' }));
    await waitFor(() => expect(actions.createOfferAction).toHaveBeenCalledTimes(1));
    const offer = actions.createOfferAction.mock.calls[0] as unknown as [unknown, FormData];
    expect(offer[1].get('workerUserId')).toBe('u-b');
    expect(offer[1].get('postingId')).toBe('p1');

    await user.click(within(sheet()).getByRole('button', { name: 'Siguiente' }));
    await user.click(within(sheet()).getByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(actions.applyToPostingAction).toHaveBeenCalledTimes(1));
  });

  it('E41: Esc closes the sheet, drops ?detalle, returns focus to the trigger and keeps the scroll position', async () => {
    const user = userEvent.setup();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 });
    render(<List />);
    const trigger = screen.getByRole('button', { name: 'Ver detalles de Carla M.' });
    await user.click(trigger);
    expect(sheet()).toBeInTheDocument();
    // Focus is inside the sheet (trapped by the dialog).
    expect(sheet()).toContainElement(document.activeElement as HTMLElement);

    // jsdom's history.back() is asynchronous and fires popstate like a browser.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.search).toBe('?filtro=1');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: expect.any(Number) });
    vi.unstubAllGlobals();
  });

  it('E41: the close button closes too; outside a DetailsBrowser the card shows no "Ver detalles"', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    await user.click(within(sheet()).getByRole('button', { name: 'Cerrar detalles' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.search).toBe('');
    cleanup();
    render(<ViewDetailsButton id="a" name="Ana R." />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('DetailsBrowser motion: View Transitions (T1811)', () => {
  const ATTR = 'data-detail-vt';
  /** Fake document.startViewTransition: records the kind on <html> and runs the update at once. */
  function installStart() {
    const kinds: (string | null)[] = [];
    const start = vi.fn((update: () => void | Promise<void>) => {
      kinds.push(document.documentElement.getAttribute(ATTR));
      const done = Promise.resolve(update());
      return { ready: done, finished: done, updateCallbackDone: done };
    });
    Object.defineProperty(document, 'startViewTransition', { configurable: true, writable: true, value: start });
    return { start, kinds };
  }

  beforeEach(() => {
    window.history.replaceState(null, '', '/offers/r1?filtro=1');
  });
  afterEach(() => {
    cleanup();
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    delete (window as { matchMedia?: unknown }).matchMedia;
    document.documentElement.removeAttribute(ATTR);
  });

  it('Siguiente / Anterior and swipes run a "next" / "previous" transition and mark the card with the direction', async () => {
    const user = userEvent.setup();
    const { kinds } = installStart();
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    expect(body()).not.toHaveAttribute('data-direction');
    expect(body()).toHaveAttribute('data-vt-card');
    expect(screen.getByTestId('profile-sheet')).toHaveAttribute('data-vt-sheet');

    await user.click(within(sheet()).getByRole('button', { name: 'Siguiente' }));
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    expect(body()).toHaveAttribute('data-direction', 'next');
    await user.click(within(sheet()).getByRole('button', { name: 'Anterior' }));
    expect(within(sheet()).getByRole('heading', { name: 'Ana R.' })).toBeInTheDocument();
    expect(body()).toHaveAttribute('data-direction', 'previous');
    swipe(body(), 320, 80);
    expect(body()).toHaveAttribute('data-direction', 'next');
    expect(kinds).toEqual(['next', 'previous', 'next']);
    await waitFor(() => expect(document.documentElement).not.toHaveAttribute(ATTR));
  });

  it('open and close run "open" / "close" transitions; Esc still returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const { kinds } = installStart();
    vi.stubGlobal('scrollTo', vi.fn());
    render(<List />);
    const trigger = screen.getByRole('button', { name: 'Ver detalles de Beto C.' });
    await user.click(trigger);
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    expect(sheet()).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.search).toBe('?filtro=1');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(kinds).toEqual(['open', 'close']);
    vi.unstubAllGlobals();
  });

  it('a ?detalle= link and browser back/forward open and close without a transition', () => {
    const { start } = installStart();
    window.history.replaceState(null, '', '/offers/r1?detalle=b');
    render(<List />);
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    act(() => {
      window.history.replaceState(null, '', '/offers/r1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('reduced motion: no transition is started, the same item and direction result', async () => {
    const user = userEvent.setup();
    const { start } = installStart();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({ matches: query.includes('reduce'), media: query }),
    });
    window.history.replaceState(null, '', '/offers/r1?detalle=a');
    render(<List />);
    await user.click(within(sheet()).getByRole('button', { name: 'Siguiente' }));
    expect(within(sheet()).getByRole('heading', { name: 'Beto C.' })).toBeInTheDocument();
    expect(body()).toHaveAttribute('data-direction', 'next');
    expect(window.location.search).toBe('?detalle=b');
    expect(start).not.toHaveBeenCalled();
    expect(document.documentElement).not.toHaveAttribute(ATTR);
  });
});
