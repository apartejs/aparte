/**
 * The story of a session in a wrapper: made by the component that shows it, or kept by the app. The same
 * file in each wrapper; what differs is the page it is played on.
 */
import { expect, vi } from 'vitest';
import { createChatSession, sessionOf, type AparteChatSession, type AparteConfig, type AparteConversationManager, type AparteMessage } from '@aparte/core';
import { sessionBench } from './a-session-bench';

/** What the page shows: nothing, a session the app keeps, or a component that makes its own. */
export type View = null | { session: AparteChatSession; held?: boolean } | { make: { config: AparteConfig; manager: AparteConversationManager; id?: string } };
export interface SessionPage {
    root: ParentNode;
    show(view: View): Promise<unknown> | void;
    /** The list a page holds, where the chat is controlled (`held`). */
    setList?(change: (list: AparteMessage[]) => AparteMessage[]): Promise<unknown> | void;
    /** The session the component made. */
    made?(): AparteChatSession;
    unmount(): void;
}

type Composer = HTMLElement & { setValue(v: string): void; submit(): void };
const until = <T>(check: () => T): Promise<T> => vi.waitFor(check, { timeout: 5000, interval: 5 });
const settle = (ms = 25): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const shown = (root: ParentNode): string[] => [...root.querySelectorAll('aparte-chat-bubble')].map((b) => ['.aparte-segments', '.aparte-content'].map((part) => b.querySelector(part)?.textContent ?? '').join('').trim());
const type = (root: ParentNode, text: string): void => { const c = root.querySelector<Composer>('aparte-composer')!; c.setValue(text); c.submit(); };
const ready = (root: ParentNode): Promise<Composer> => until(() => { const c = root.querySelector<Composer>('aparte-composer'); expect(c?.submit).toBeTruthy(); return c!; });

/** Kept by the app: it goes on unseen, comes back with its end, and another one takes its place. */
export async function aSessionTheAppKeeps(mount: (view: View) => Promise<SessionPage>): Promise<void> {
    const [one, two] = [sessionBench(), sessionBench()];
    const mine = createChatSession({ config: one.config }), other = createChatSession({ config: two.config });
    const page = await mount({ session: mine });
    await ready(page.root);
    await settle();
    expect(sessionOf(page.root.querySelector('[data-aparte-chat], aparte-chat'))).toBe(mine);
    type(page.root, 'hello');
    await until(() => expect(one.replies).toHaveLength(1));
    one.replies[0]!.say('begun ');
    await until(() => expect(shown(page.root).at(-1)).toContain('begun'));
    await page.show(null);
    await settle();
    expect(one.replies[0]!.cut).toBe(false);
    one.replies[0]!.say('and ended');
    one.replies[0]!.end();
    await settle();
    await page.show({ session: mine });
    await until(() => expect(shown(page.root)).toEqual(['hello', 'begun and ended']));
    await page.show({ session: other });
    await until(() => expect(shown(page.root)).toEqual([]));
    type(page.root, 'elsewhere');
    await until(() => expect(two.requests).toHaveLength(1));
    expect(mine.getMessages()).toHaveLength(2);
    await page.show({ session: mine });
    await until(() => expect(shown(page.root)).toEqual(['hello', 'begun and ended']));
    page.unmount();
    await settle();
    expect(mine.disposed).toBe(false);
}

/** The parent's list stays an order: a message taken out of it is out of the chat and of the next request. */
export async function aListTheParentHolds(mount: (view: View) => Promise<SessionPage>): Promise<void> {
    const bench = sessionBench();
    const session = createChatSession({ config: bench.config });
    const page = await mount({ session, held: true });
    await ready(page.root);
    await settle();
    type(page.root, 'one');
    await until(() => expect(bench.replies).toHaveLength(1));
    bench.replies[0]!.say('A');
    bench.replies[0]!.end();
    await until(() => expect(session.getSnapshot().status).toBe('idle'));
    await until(() => expect(shown(page.root)).toEqual(['one', 'A']));
    await page.setList!((list) => list.slice(0, 1));
    await until(() => expect(shown(page.root)).toEqual(['one']));
    type(page.root, 'two');
    await until(() => expect(bench.requests).toHaveLength(2));
    expect(JSON.stringify(bench.requests[1]!.messages)).not.toContain('"A"');
    expect(session.getMessages().slice(0, 2).map((m) => m.content)).toEqual(['one', 'two']);
    bench.replies[1]!.end();
    page.unmount();
}

/** Made by the component: closed with it, what came on the disk; another key opens another conversation. */
export async function aSessionTheComponentMakes(mount: (view: View) => Promise<SessionPage>): Promise<void> {
    const { config, manager, replies, kept, last } = sessionBench();
    await manager.init();
    const { id: other } = await manager.createNew('other');
    await manager.addMessage(other, { id: 'o', role: 'user', content: 'before', timestamp: 1 });
    const page = await mount({ make: { config, manager } });
    await ready(page.root);
    await settle();
    type(page.root, 'first');
    await until(() => expect(replies).toHaveLength(1));
    replies[0]!.say('whole');
    replies[0]!.end();
    await until(() => expect(page.made!().getSnapshot().status).toBe('idle'));
    const first = page.made!().getSnapshot().conversationId!;
    await page.show({ make: { config, manager, id: other } });
    await until(() => expect(shown(page.root)).toEqual(['before']));
    expect(kept(first)).toEqual(['first', 'whole']);
    type(page.root, 'more');
    await until(() => expect(replies).toHaveLength(2));
    replies[1]!.say('half');
    await until(() => expect(shown(page.root).at(-1)).toContain('half'));
    const session = page.made!();
    page.unmount();
    await until(() => expect(session.disposed).toBe(true));
    expect(replies[1]!.cut).toBe(true);
    await until(() => expect(kept(other)).toEqual(['before', 'more', 'half']));
    expect(last(other)).toMatchObject({ interrupted: 'page' });
}
