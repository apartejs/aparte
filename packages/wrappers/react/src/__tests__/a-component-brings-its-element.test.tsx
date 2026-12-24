/**
 * A component defines the element it draws: an app that shows a list imports the list, and nothing
 * else has to be called. Core's root defines them all for now, so it is kept quiet here.
 */
import React, { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { AparteConversationList, AparteLauncher, AparteSidebar, AparteSuggestions } from '../index';

vi.mock('../../../../core/src/define-all.js', () => ({ defineAll: () => { /* the root, defining nothing */ } }));

const rows = [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }];
const titles = (root: Element): string[] => [...root.querySelectorAll('[data-select-id]')].map((row) => row.getAttribute('data-select-id')!);

afterEach(() => { cleanup(); document.body.replaceChildren(); });

it('importing the components defines nothing', () => {
    for (const tag of ['aparte-conversation-list', 'aparte-launcher', 'aparte-sidebar', 'aparte-suggestions']) {
        expect(customElements.get(tag), tag).toBeUndefined();
    }
    expect([AparteConversationList, AparteLauncher, AparteSidebar, AparteSuggestions].every(Boolean)).toBe(true);
});

// Each needs a tag nothing has defined yet, so each story has a tag of its own.
it('what a server sent is hydrated, then drawn', async () => {
    const page = <AparteSuggestions suggestions='["Ask me"]' />;
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(page);
    expect(customElements.get('aparte-suggestions')).toBeUndefined();
    const errors: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: (e) => { errors.push(e); } }); });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('Ask me');
    act(() => root.unmount());
});

it('drawn in a node that is not in the page yet, it has its rows once it is', () => {
    const away = document.createElement('div');
    render(<StrictMode><AparteConversationList conversations={rows as never} /></StrictMode>, { container: away });
    document.body.append(away);
    expect(titles(away)).toEqual(['a', 'b']);
});

it('a component is defined when it is drawn, and it alone', () => {
    const { container } = render(<AparteLauncher />);
    expect(container.querySelector('aparte-launcher')).toBeInstanceOf(customElements.get('aparte-launcher')!);
    expect(customElements.get('aparte-sidebar')).toBeUndefined();
});
