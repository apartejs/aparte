/**
 * A component defines the element it draws: an app that shows a list imports the list, and nothing
 * else has to be called. Core's root defines them all for now, so it is kept quiet here.
 */
import React, { StrictMode, useLayoutEffect, useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { AparteElementSpec } from '@aparte/core';
import { renderToString } from 'react-dom/server';
import { AparteConversationList, AparteLauncher, AparteSidebar, AparteSplit, AparteSuggestions, createAparteElement } from '../index';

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
    // What the server sends, where the function that defines the element is empty: written out,
    // since rendering it here defines it.
    const sent = '<aparte-suggestions defer-hydration=""></aparte-suggestions>';
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = sent;
    expect(customElements.get('aparte-suggestions')).toBeUndefined();
    const errors: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, page, { onRecoverableError: (e) => { errors.push(e); } }); });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('Ask me');
    act(() => root.unmount());
    expect(renderToString(page)).toBe(sent);
});

it('drawn in a node that is not in the page yet, it has its rows once it is', () => {
    const away = document.createElement('div');
    render(<StrictMode><AparteConversationList conversations={rows as never} /></StrictMode>, { container: away });
    document.body.append(away);
    expect(titles(away)).toEqual(['a', 'b']);
});

it('a component is defined when it is drawn, and it alone: its ref can be called at once', () => {
    const { container } = render(<AparteLauncher ref={(el) => { el?.show(); }} />);
    expect(container.querySelector('aparte-launcher')!.open).toBe(true);
    expect(customElements.get('aparte-sidebar')).toBeUndefined();
});

it('what a component holds finds its element ready, from its first effect', () => {
    const Child = () => {
        const here = useRef<HTMLSpanElement>(null);
        useLayoutEffect(() => { here.current!.closest('aparte-sidebar')!.toggle(); }, []);
        return <span ref={here} />;
    };
    expect(() => render(<AparteSidebar><Child /></AparteSidebar>)).not.toThrow();
});

it('a property set through the ref reaches the element', () => {
    const seen: unknown[] = [];
    render(<AparteSplit ref={(el) => { if (el) seen.push(el instanceof customElements.get('aparte-split')!); }} />);
    expect(seen).toEqual([true]);
});

it('an element of the app defined between two renders keeps the last value it was given', async () => {
    const spec: AparteElementSpec<Record<never, never>, { rows?: string[] }, Record<never, never>> = { tag: 'x-late-rows', attributes: [], properties: ['rows'], events: [], initial: [] };
    const Late = createAparteElement(spec);
    const { rerender } = render(<Late rows={['old']} />);
    let held: unknown;
    customElements.define('x-late-rows', class extends HTMLElement { set rows(value: unknown) { held = value; } });
    rerender(<Late rows={['new']} />);
    await customElements.whenDefined('x-late-rows');
    await Promise.resolve();
    expect(held).toEqual(['new']);
});
