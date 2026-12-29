/**
 * aparté's real chat with any kit: the chat, the conversation list, the model selector, a
 * scripted model. `window.realchat` is for measures and gestures. `?n=1000` loads a long thread,
 * `?slow` makes the replies slow, and `?slow=6` as many times longer, for what must happen while one is written.
 */
import * as core from '@aparte/core/all';
import {
    AparteClient, AparteConfig, AparteDirectTransport, aparteGlobalConfig, attachConfig, registerDefaultRenderers, showToast,
    type AparteChatViewport, type AparteConversationList, type AparteMessage, type AparteMountedView,
} from '@aparte/core/all';
import { defineKit, mountedRoles, type AparteKit, type RoleSlot } from '@aparte/core/kit';
import { setupAparteKit } from '@aparte/kit';
import { setupRegenerateWith } from '@aparte/plugin-model-selector';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
import { createScenarioProvider } from '@aparte/provider-scenario';

const LINES = [
    'Here is a rather short answer.',
    'An answer with **some bold** and a list:\n\n- one\n- two\n- three',
    'A somewhat longer paragraph, so that the rows do not all have the same height, and the scrolling looks like that of a real conversation held over several days.',
    '```js\nconst a = 1;\nconsole.log(a);\n```',
];

/** Each thread has ids of its own, as another conversation does. */
let threads = 0;
export const thread = (n: number, key = ++threads): AparteMessage[] => Array.from({ length: n }, (_, i) => ({
    id: `t${key}-m${i}`,
    role: i % 2 ? 'assistant' : 'user',
    content: i % 2 ? LINES[(i >> 1) % 4]! : `Question ${i / 2 + 1}`,
    timestamp: 1766400000000 + i * 60000,
}));

/**
 * How often a component of the kit was drawn: core counts what it tells it here, and a page whose
 * framework may draw it for reasons of its own adds to it.
 */
export const draws = { count: 0 };

function counted(kit: AparteKit | null): AparteKit | null {
    if (!kit) return kit;
    const roles = Object.fromEntries(Object.entries(kit.roles).map(([role, how]) => [role, typeof how !== 'function' ? how
        : (box: HTMLElement, props: unknown, slot: RoleSlot) => {
            draws.count++;
            const view = (how as (box: HTMLElement, props: unknown, slot: RoleSlot) => AparteMountedView<unknown>)(box, props, slot);
            return { ...view, update(next: unknown) { draws.count++; view.update(next); } };
        }]));
    return { ...kit, roles: roles as AparteKit['roles'] };
}

/** The chat and the list a page drew itself, with a framework's own components. */
export interface Drawn {
    chat: HTMLElement;
    list: AparteConversationList;
    /** Hands the messages to the component that owns them. */
    setMessages(messages: AparteMessage[]): void;
}

/** What the page offers to a measure or a gesture test. */
export interface RealChat {
    /** The page's own core, which `places.ts` draws the plugins with. */
    core: typeof core;
    defineKit: typeof defineKit;
    /** Gives a part of the page a kit of its own. */
    own(el: HTMLElement, kit: AparteKit | null): void;
    chat: HTMLElement;
    list: AparteConversationList;
    viewport: AparteChatViewport;
    /** The app's column around the list: the first real box, whatever a wrapper puts between. */
    readonly column: HTMLElement;
    errors: string[];
    config: typeof aparteGlobalConfig;
    mountedRoles: typeof mountedRoles;
    showToast: typeof showToast;
    frame(): Promise<void>;
    /** Puts these messages in the thread, whoever draws it. */
    show(messages: AparteMessage[]): void;
    /** Loads `n` messages; times in ms: the script, then the visible rows ready, then the picture. */
    load(n: number): Promise<{ js: number; ready: number; image: number }>;
    count(): { nodes: number; rows: number; live: number; mounted: number };
    /** Scrolls the whole thread up then down by `step` pixels, a frame at each step. */
    tour(step?: number): Promise<{ worst: number; empty: number; images: number }>;
    bottom(): number;
    /** One reply of `chunks` pieces; answers how often a component of the kit was drawn while it was written. */
    stream(chunks: number): Promise<number>;
    /**
     * A page of a framework: how long a heavy navigation of the app takes, in ms, while a role
     * changes every `every` ms (0: none does).
     */
    navigate?(every: number): Promise<number>;
}

declare global {
    interface Window { realchat: RealChat }
}

export function startRealChat(kit: AparteKit | null, { root = document.body, drawn }: { root?: HTMLElement; drawn?: Drawn } = {}): RealChat {
    const errors: string[] = [];
    addEventListener('error', (e) => errors.push(e.message));
    const params = new URLSearchParams(location.search);
    registerDefaultRenderers();
    setupStreamingMarkdownProvider();
    // The look goes to a config no chat reads: a test puts our list in a chat of any kit, and this defines it.
    setupAparteKit(new AparteConfig());
    aparteGlobalConfig.setKit(counted(kit));
    aparteGlobalConfig.setBubbleActions({ copy: true, edit: true, retry: true, feedback: true });
    const pacing = params.has('slow') ? { pacing: { chunk: 6, delay: 260 } } : {};
    for (const id of ['alpha', 'beta']) {
        aparteGlobalConfig.registerAIProvider(createScenarioProvider({
            id, ...pacing,
            turns: ['Hello! I am a scripted model: I always answer the same thing, word after word, at the pace of typing. '.repeat(Number(params.get('slow')) || 1).trim(), 'And here is the rest.'],
        }));
    }
    setupRegenerateWith();
    aparteGlobalConfig.setTransport(new AparteDirectTransport({ byok: true }));
    new AparteClient().start();

    if (!drawn) root.innerHTML = `<div style="display:grid;grid-template-columns:260px 1fr;height:100vh;box-sizing:border-box">
        <div style="overflow:auto;border-inline-end:1px solid var(--aparte-border);padding:8px"><aparte-conversation-list></aparte-conversation-list></div>
        <aparte-chat style="min-width:0;height:100vh"></aparte-chat></div>`;
    const list = drawn?.list ?? root.querySelector('aparte-conversation-list') as AparteConversationList;
    const chat = drawn?.chat ?? root.querySelector<HTMLElement>('aparte-chat')!;
    const viewport = chat.querySelector('aparte-chat-viewport') as AparteChatViewport;

    const now = Date.now();
    let items = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, title: `Conversation ${i + 1}`, updatedAt: now - (i * 864e5) / 3 }));
    const show = (): void => { list.conversations = items; };
    const change = (id: string, patch: object): void => {
        items = items.map((i) => (i.id === id ? { ...i, ...patch } : i));
        show();
    };
    show();
    list.setAttribute('active-id', 'c0');
    list.moveTargets = [{ key: 'docs', label: 'Documents' }, { key: 'ops', label: 'Operations' }];
    list.addEventListener('aparte-conversation-delete', ({ detail: { id } }) => {
        items = items.filter((i) => i.id !== id);
        show();
        showToast('Conversation deleted', { target: chat, tone: 'success' });
    });
    list.addEventListener('aparte-conversation-rename', ({ detail: { id, title } }) => change(id, { title }));
    list.addEventListener('aparte-conversation-pin', ({ detail: { id } }) => change(id, { pinnedAt: now }));
    list.addEventListener('aparte-conversation-move', ({ detail: { id, to } }) => change(id, { group: list.moveTargets.find((t) => t.key === to) }));

    // A page of a framework writes the picker in its own toolbar.
    if (!drawn) {
        const bar = chat.querySelector('aparte-composer-toolbar') ?? chat.querySelector('.aparte-composer-row');
        const picker = document.createElement('aparte-model-selector');
        picker.setAttribute('auto-select', '');
        picker.setAttribute('searchable', '');
        bar?.prepend(picker);
    }

    // A wrapper's transcript is the framework's: the element scrolls, with no container of core's inside.
    const scroller = (): HTMLElement => viewport.querySelector<HTMLElement>('.aparte-viewport-container') ?? viewport;
    const frame = (): Promise<void> => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
    const rows = (): number => viewport.querySelectorAll('[data-aparte-part="copy"]').length;
    const visibleReady = (): boolean => {
        const box = scroller().getBoundingClientRect();
        return [...viewport.querySelectorAll('.aparte-action-bar')]
            .filter((bar) => {
                const r = bar.closest('aparte-chat-bubble')!.getBoundingClientRect();
                return r.bottom > box.top && r.top < box.bottom;
            })
            .every((bar) => bar.querySelector('[data-aparte-part]'));
    };

    const realchat: RealChat = {
        core,
        defineKit,
        own(el, own) {
            const config = new AparteConfig();
            config.setKit(own);
            attachConfig(el, config);
        },
        chat, list, viewport,
        get column() {
            let at = list.parentElement!;
            while (getComputedStyle(at).display === 'contents') at = at.parentElement!;
            return at;
        },
        errors, config: aparteGlobalConfig, mountedRoles, frame, showToast,
        show(messages) { if (drawn) drawn.setMessages(messages); else viewport.setMessages(messages); },
        async load(n) {
            const start = performance.now();
            realchat.show(thread(n));
            while (n && viewport.querySelectorAll('aparte-chat-bubble').length < n) await new Promise((r) => { setTimeout(r, 0); });
            const js = performance.now() - start;
            while (!visibleReady() && performance.now() - start < 30000) await new Promise((r) => { setTimeout(r, 0); });
            const ready = performance.now() - start;
            await frame();
            return { js, ready, image: performance.now() - start };
        },
        count() {
            const { live, mounted } = mountedRoles();
            return { nodes: chat.querySelectorAll('*').length, rows: rows(), live, mounted };
        },
        async tour(step = 700) {
            const s = scroller();
            let worst = 0;
            let empty = 0;
            let images = 0;
            const go = async (to: number): Promise<void> => {
                const direction = Math.sign(to - s.scrollTop);
                while (Math.abs(s.scrollTop - to) > step) {
                    const start = performance.now();
                    s.scrollTop += direction * step;
                    await new Promise(requestAnimationFrame);
                    worst = Math.max(worst, performance.now() - start);
                    images++;
                    if (!visibleReady()) empty++;
                }
                s.scrollTop = to;
                await frame();
            };
            await go(0);
            await go(s.scrollHeight - s.clientHeight);
            return { worst, empty, images };
        },
        bottom() {
            const s = scroller();
            return Math.round(s.scrollHeight - s.clientHeight - s.scrollTop);
        },
        async stream(chunks) {
            // Six letters a piece, no wait between two: what is measured is what a piece costs.
            aparteGlobalConfig.registerAIProvider(createScenarioProvider({ id: 'long', name: 'Long', pacing: { chunk: 6, delay: 0 }, turns: ['words '.repeat(chunks)] }));
            const started = new Promise((r) => { addEventListener('aparte-message-start', r, { once: true }); });
            const done = new Promise((r) => { addEventListener('aparte-message-done', r, { once: true }); });
            chat.querySelector('aparte-composer')!.dispatchEvent(new CustomEvent('aparte-send', {
                bubbles: true, composed: true, detail: { content: 'Go on', timestamp: Date.now(), modelId: 'scripted', providerId: 'long' },
            }));
            await started;
            // The row of the new reply, Send turned into Stop: drawn as it starts, not by its pieces.
            await new Promise((r) => { setTimeout(r, 100); });
            const before = draws.count;
            let last = before;
            const watch = setInterval(() => { last = draws.count; }, 0);
            await done;
            clearInterval(watch);
            return last - before;
        },
    };
    window.realchat = realchat;
    const n = Number(params.get('n') ?? 0);
    if (n) void realchat.load(n);
    document.documentElement.dataset['realchat'] = 'ready';
    return realchat;
}
