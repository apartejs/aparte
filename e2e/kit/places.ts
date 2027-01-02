/**
 * Every place of a chat where something is pressed, typed in, chosen or opened, the plugins' among
 * them, and the count that says who draws each. A script for a page of `realchat.ts`, made by
 * `placesInPage()` (`e2e/tools/scenes.mjs`): the plugins run on that page's own core, so one file
 * serves every kit app and none of them has to know a plugin. It leaves `window.places`.
 */
import type { AparteBrowser, AparteChatRequest, AparteMessage, AparteSegment, AparteViews } from '@aparte/core';
import { setupApproval } from '@aparte/plugin-approval';
import { setupArtifacts } from '@aparte/plugin-artifacts';
import '@aparte/plugin-artifacts/panel';
import { setupSpeech } from '@aparte/plugin-speech';
import { setupMediaCard } from '@aparte/plugin-cards/media';
import { setupPlaceCard } from '@aparte/plugin-cards/place';
import { setupProductCard } from '@aparte/plugin-cards/product';
import '@aparte/plugin-diff';
import { setupSubagents } from '@aparte/plugin-subagents';
import { setupTerminal } from '@aparte/plugin-terminal';
import '@aparte/plugin-triggers';
import { createScenarioProvider } from '@aparte/provider-scenario';
import type {} from './realchat';

/**
 * What the chat draws itself, whatever the kit, and why. Everything else a person can act on is in
 * a role (`data-aparte-role`) or in the layer a kit opens. A line here nothing on the page answers
 * to fails the count too: what became a role leaves the list.
 */
export const OURS: Record<string, string> = {
    // HTML written in the middle of a text, by the hundred.
    '.aparte-code-copy, .aparte-tool-copy, .aparte-tool-open, .aparte-terminal-copy': 'a small button in a line of a reply',
    '.aparte-citation': 'a mark in a sentence',
    '.aparte-image-held[role="button"]': 'stands for a picture, in a link of a reply',
    'summary': 'a line that opens: the browser\'s own, in a reply',
    // The name is more than the word shown, or is a thing of the app's.
    '.aparte-context__toggle, .aparte-context__action': 'the gauge: a reading that is pressed',
    '.aparte-launcher__button': 'the app\'s mark; it may be a button the app wrote',
    '.aparte-art-card__open': 'a document on one line: it says Open and names the document',
    '.aparte-diff-file__toggle, .aparte-diff-line__gutter, .aparte-diff-hunk__action, .aparte-diff-fold__show': 'the lines of a diff',
    '.aparte-thumb__remove, .aparte-thumb[role="button"], .aparte-thumb [role="button"]': 'on a picture of ours',
    // The focus stays elsewhere, or a selection must stand.
    '.aparte-quote-btn': 'a press on it must not undo the selection',
    'aparte-triggers [role="listbox"], aparte-triggers [role="option"]': 'the list of "/": the focus stays in the message',
    // Whole things of ours, with their own sheet.
    'aparte-composer-input [contenteditable], aparte-chat-bubble [contenteditable]': 'the message being written, and one being edited',
    '.aparte-shell-input, .aparte-shell-stop, .aparte-shell-again': 'the screen of a terminal: the line being typed is a line of it',
    '.aparte-conv-item__select': 'a conversation: a row, not a button',
    '.aparte-scroll-rail__tick': 'the marks of the rail',
    '.aparte-citation-card, .aparte-citation-card button': 'the card of a source',
    '.aparte-alert__dismiss': 'a notice, which may stand outside any chat',
    '.aparte-rich-card button, .aparte-media__lightbox, .aparte-media__lightbox button': 'a card: `ctx.action()` hands the app a button',
};

/** Whatever a person can act on, by its tag or by what it says it is. */
const CONTROLS = [
    'button, input, textarea, select, summary, dialog, [contenteditable]:not([contenteditable="false"])',
    ...['button', 'textbox', 'searchbox', 'combobox', 'listbox', 'option', 'tablist', 'tab', 'menu', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
        'dialog', 'alertdialog', 'checkbox', 'radio', 'radiogroup', 'switch', 'slider'].map((role) => `[role="${role}"]`),
].join(', ');
/** The classes of `@aparte/kit`: on a page drawn by another kit, nothing wears one. */
const OF_OUR_KIT = /(?:^|\s)(aparte-(?:btn|field|checkbox|radio|kbd|menu|dialog|tabs)(?:--|__|\s|$)\S*)/;

export interface Count {
    /** The roles asked for, and the lines of the list that something answers to. */
    seen: string[];
    /** Drawn by nobody we know: it should ask for a role, or be on the list with its reason. */
    strangers: string[];
    /** Wears a class of our kit, which another kit does not come with. */
    undressed: string[];
}

const said = (el: Element): string =>
    `<${el.localName}${el.getAttribute('role') ? ` role="${el.getAttribute('role')}"` : ''} class="${el.getAttribute('class') ?? ''}"> "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" in <${el.parentElement?.closest('[class*="aparte-"]')?.getAttribute('class') ?? el.parentElement?.localName}>`;

/** Reads the whole page as it stands: these pages hold a chat and nothing else, but for what a test wrote (`data-app`). */
function count(): Count {
    const strangers: string[] = [];
    const undressed: string[] = [];
    const oursIsOn = config.getKit()?.name === 'aparte';
    const seen = new Set([...document.querySelectorAll('[data-aparte-role]')].map((box) => box.getAttribute('data-aparte-role')!));
    for (const el of document.querySelectorAll(CONTROLS)) {
        if (el.closest('[data-app]')) continue;
        // A library measures a field that grows with a copy of its own, outside the chat and out of everybody's reach.
        if (el.matches('body > textarea[aria-hidden="true"]')) continue;
        const line = Object.keys(OURS).find((selector) => el.matches(selector));
        if (line) seen.add(line);
        else if (!el.closest('[data-aparte-role], [data-aparte-layer]')) strangers.push(said(el));
        const worn = OF_OUR_KIT.exec(el.getAttribute('class') ?? '')?.[1];
        // `dialog-triggers.ts` closes a dialog from outside by this name: the one a card opens keeps it.
        if (worn && !oursIsOn && !el.matches('.aparte-media__lightbox')) undressed.push(`${worn} on ${said(el)}`);
    }
    return { seen: [...seen], strangers: [...new Set(strangers)], undressed: [...new Set(undressed)] };
}

// ─── The places ──────────────────────────────────────────────────────────────

const AT = 1766400000000;
/** The test answers for them (`page.route`). */
const picture = (i: number): string => `https://pictures.example/${i}.svg`;
const lines = (n: number, changed = 0): string => `${Array.from({ length: n }, (_, i) => (i + 1 === changed ? `LINE ${i + 1}` : `line ${i + 1}`)).join('\n')}\n`;

type Loose = Record<string, unknown>;
/** Each is a document, a file, a call of its own: what a plugin remembers of one is not of the next. */
let written = 0;
const segments = (...all: Loose[]): AparteSegment[] => all.map((s, index) => ({ id: `s${++written}`, index, ...s })) as unknown as AparteSegment[];
const user = (content = 'A question', more: Loose = {}): AparteMessage => ({ id: 'q1', role: 'user', content, timestamp: AT, ...more });
const reply = (...all: Loose[]): AparteMessage => ({ id: 'a1', role: 'assistant', content: '', timestamp: AT + 1, segments: segments(...all) });

const DOCUMENT = { type: 'artifact', artifactType: 'html', mimeType: 'text/html', title: 'Page', content: '<p>hi</p>', isStreaming: false };
const FILE = { type: 'artifact', artifactType: 'pdf', mimeType: 'application/pdf', title: 'Report', content: 'make()', isStreaming: false };
const COMMAND = { type: 'tool_call', status: 'resolved', toolCall: { id: 'c1', name: 'run_command', input: { command: 'pnpm test' } }, result: '12 passed' };
const CALL = { type: 'tool_call', status: 'resolved', toolCall: { id: 'c2', name: 'search', input: { q: 'x' } }, result: 'ok' };
const AGENT = {
    type: 'tool_call', status: 'resolved', toolCall: { id: 'c3', name: 'task', input: { prompt: 'Look' } }, result: 'Found it',
    subagent: { id: 'g1', name: 'Reader', status: 'done', segments: [{ id: 'g1s', type: 'text', content: 'Found it.' }] },
};
const CITED = 'The sky is blue.';
const source = (id: string): Loose => ({ id, url: `https://${id}.example/`, title: id });

let host: HTMLElement | null = null;
/**
 * An app of a framework writes the elements beside its chat with the wrapper's component, which leaves on
 * the element its place in the app's tree: a kit draws there with the app's contexts (`outlet.ts` of each wrapper).
 */
function lend(to: HTMLElement): void {
    for (const framework of ['react', 'vue', 'svelte', 'angular']) {
        const place = Symbol.for(`aparte.${framework}`);
        const from = [window.realchat.chat, ...window.realchat.chat.querySelectorAll('*')].find((el) => place in el);
        if (from) (to as unknown as Record<symbol, unknown>)[place] = (from as unknown as Record<symbol, unknown>)[place];
    }
}
/** Beside the chat, with a control of the test before it: what the Tab key starts from. */
function beside(...nodes: Element[]): void {
    host ??= document.body.appendChild(Object.assign(document.createElement('div'), { id: 'places' }));
    host.style.cssText = 'position:fixed;inset-block:0;inset-inline-end:0;inline-size:480px;overflow:auto;padding:12px;box-sizing:border-box;display:grid;gap:12px;align-content:start;background:var(--aparte-bg);color:var(--aparte-text)';
    lend(host);
    document.body.style.paddingInlineEnd = '480px'; // the chat keeps its own width, nothing of it under
    const before = document.createElement('button');
    before.textContent = 'Before';
    before.dataset['app'] = 'before';
    if (!host.firstChild) host.append(before);
    host.append(...nodes);
}
function make<T extends HTMLElement>(tag: string, attributes: Record<string, string> = {}): T {
    const el = document.createElement(tag) as T;
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    return el;
}

function panel(): HTMLElement {
    const el = make<HTMLElement & { documents: unknown }>('aparte-artifact-panel');
    el.style.blockSize = '240px';
    const version = (index: number): Loose => ({ documentId: 'd', index, author: 'model', messageId: 'm', segmentId: `v${index}`, mimeType: 'text/html', artifactType: 'html', content: `<p>${index}</p>` });
    const versions = [1, 2, 3].map(version);
    el.documents = [{ id: 'd', title: 'Page', versions, latest: versions[2] }];
    return el;
}
function diff(): HTMLElement {
    const el = make<HTMLElement & { diff: unknown; hunkActions: unknown }>('aparte-diff', { commentable: '' });
    el.diff = { path: 'src/parse.ts', before: lines(60), after: lines(60, 30) };
    el.hunkActions = [{ id: 'revert', label: 'Revert' }];
    return el;
}
/** The view of the sub-agent of the reply on screen. */
const view = (): HTMLElement => make('aparte-subagent-view', { closable: '', for: window.realchat.chat.id || (window.realchat.chat.id = 'the-chat'), 'message-id': 'a1', 'agent-id': 'g1' });
/** What opens beside a chat: a kind that opens many times, one that opens once, a page and a terminal. */
const views = (...open: string[]): HTMLElement => {
    const el = make<AparteViews>('aparte-views', { for: window.realchat.chat.id || (window.realchat.chat.id = 'the-chat') });
    el.style.blockSize = '340px';
    const text = (label: string) => (box: HTMLElement): { update(): void; destroy(): void } => {
        box.append(Object.assign(document.createElement('p'), { textContent: `The ${label}` }));
        return { update() {}, destroy() {} };
    };
    const element = <T extends HTMLElement>(tag: string, ready: (one: T) => void) => (box: HTMLElement): { update(): void; destroy(): void; focus(): void } => {
        const one = make<T>(tag);
        ready(one);
        box.append(one);
        return { update() {}, destroy() {}, focus: () => one.focus() };
    };
    // Told once it is an element: a framework's page may bring it a turn later.
    void customElements.whenDefined('aparte-views').then(() => {
        el.registerView({ id: 'changes', label: 'Changes', icon: 'edit', keys: 'Ctrl+Shift+Y', unique: true, hint: '+4 −1', mount: text('changes') });
        el.registerView({ id: 'browser', label: 'Browser', icon: 'maximize', mount: element<AparteBrowser>('aparte-browser', (one) => {
            one.resolve = (url) => (url.includes(':5173') ? { srcdoc: '<h1>It runs</h1>', title: 'It runs' } : { refused: 'Nothing answers there.' });
            one.starts = [{ label: 'Run it', description: 'And open the page', icon: 'terminal', act: () => { one.url = 'localhost:5173'; } }];
        }) });
        el.registerView({ id: 'notes', label: 'Notes', icon: 'file', keys: 'Ctrl+Shift+U', mount: text('notes') });
        el.registerView({ id: 'terminal', label: 'Terminal', icon: 'terminal', mount: element<HTMLElement & { run: unknown }>('aparte-shell', (one) => {
            one.run = (line: string, { write }: { write(text: string): void }) => { write(`${line}: done`); return { exitCode: line === 'false' ? 1 : 0 }; };
        }) });
        el.visible = true;
        for (const kind of open) el.open(kind);
    });
    return el;
};
const launcher = (): HTMLElement => {
    const el = make('aparte-launcher', { heading: 'Help', maximizable: 'panel' });
    el.append(Object.assign(document.createElement('p'), { textContent: 'The card' }));
    return el;
};
const gauge = (): HTMLElement => make('aparte-context', { window: '1000', used: '900' });

/** The reply is on the page: a framework draws it a turn after it is given. */
async function drawn(): Promise<void> {
    while (!window.realchat.viewport.querySelector('aparte-chat-bubble[message-id="a1"]')) await window.realchat.frame();
}

const composer = (): HTMLElement => window.realchat.chat.querySelector('aparte-composer')!;
const inComposer = (...tags: string[]): void => { composer().querySelector('aparte-composer-send')!.before(...tags.map((tag) => document.createElement(tag))); };

/** Sends a message to one of the models below. */
const ask = (providerId: string): void => {
    composer().dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'Go on', timestamp: Date.now(), modelId: 'scripted', providerId } }));
};

/** A file that is made when the test says so. */
let made: (() => void) | null = null;
/** With an Open button on each, or each on one line. */
const documents = (open: true | 'line'): void => {
    setupArtifacts({ open, onBinary: () => new Promise((done) => { made = () => done({ buffer: 'x', mime: 'application/pdf', filename: 'report.pdf' }); }) });
};

function slash(): void {
    const el = make<HTMLElement & { triggers: unknown }>('aparte-triggers');
    el.triggers = [{ char: '/', items: [{ id: 'one', label: 'One', description: 'The first' }, { id: 'two', label: 'Two', badge: 'Beta' }, { id: 'more', label: 'More', children: [{ id: 'three', label: 'Three' }] }] }];
    composer().prepend(el);
}

const PLACES: Record<string, () => void | Promise<void>> = {
    document: () => { documents(true); window.realchat.show([user(), reply(DOCUMENT)]); },
    /** Half of it is there, and the rest does not come before Stop. */
    'document being written': () => ask('writes'),
    /** Two messages wait for the end of a reply that does not come. */
    'messages that wait': () => {
        config.setQueueWhileStreaming(true);
        ask('writes');
    },
    'long thread': () => { window.realchat.show([...Array.from({ length: 24 }, (_, i) => ({ id: `long${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: 'Several lines of it. '.repeat(20), timestamp: AT + i }))]); },
    'document on a line': () => { documents('line'); window.realchat.show([user(), reply(DOCUMENT)]); },
    file: () => { documents(true); window.realchat.show([user(), reply(FILE)]); },
    command: () => window.realchat.show([user(), reply(COMMAND)]),
    'reply cut short': () => window.realchat.show([user(), { ...reply({ type: 'text', content: 'It begins' }), content: 'It begins', status: 'completed', finishReason: 'length', model: { providerId: 'goes-on', modelId: 'scripted' } }]),
    checkpoint: () => window.realchat.show([user('One'), { ...reply({ type: 'text', content: 'Two' }), id: 'a0' }, user('Three', { id: 'q2', contextSummary: { summary: 'They **said** two things.', count: 2, createdAt: AT } })]),
    panel: () => beside(panel()),
    agent: async () => { window.realchat.show([user(), reply(AGENT)]); await drawn(); beside(view()); },
    diff: () => beside(diff()),
    launcher: () => beside(launcher()),
    views: () => beside(views()),
    modes: () => inComposer('aparte-approval-mode'),
    pictures: () => window.realchat.show([user(), reply({ type: 'card', card: 'media', data: { variant: 'strip', title: 'Trip', items: [0, 1, 2].map((i) => ({ src: picture(i), title: `Picture ${i}` })) } }, { type: 'text', content: CITED })]),
    slash,
    /** Everything at once, for the count. */
    everything: async () => {
        const { viewport, config, core } = window.realchat;
        const card = (name: string, data: Loose): Loose => ({ type: 'card', card: name, data });
        window.realchat.show([
            user('Two files', { attachments: [{ id: 'f1', name: 'photo.svg', type: 'image/svg+xml', url: picture(0) }, { id: 'f2', name: 'note.pdf', type: 'application/pdf', url: 'data:,x' }] }),
            {
                ...reply(
                    { type: 'thinking', content: 'Thinking.', collapsed: false },
                    { type: 'text', content: CITED, sources: ['one', 'two', 'three', 'four'].map(source), citations: [{ end: CITED.length, sources: ['one', 'two'] }] },
                    { type: 'text', content: 'A picture in a link: [![a cat](https://elsewhere.example/cat.png)](https://elsewhere.example/)' },
                    { type: 'code', language: 'js', content: 'const a = 1;' },
                    CALL, COMMAND, AGENT, DOCUMENT, FILE,
                    card('media', { variant: 'strip', title: 'Trip', items: Array.from({ length: 9 }, (_, i) => ({ src: picture(i), title: `Picture ${i}` })) }),
                    card('place', { places: ['Casa', 'Mercado', 'Livraria'].map((name) => ({ name, address: 'Porto', phone: '+351 220 000 000' })) }),
                    card('product', { name: 'Lamp', price: 40, currency: 'EUR', actions: [{ label: 'Buy', id: 'buy', primary: true }] }),
                ),
                finishReason: 'length', model: { providerId: 'goes-on', modelId: 'scripted' },
            },
            user('And then?', { id: 'q2', contextSummary: { summary: 'They **said** two things.', count: 2, createdAt: AT } }),
            { ...reply({ type: 'text', content: 'It is mild in Lille. '.repeat(40) }), id: 'a2' },
        ]);
        config.registerToolLineProvider((segment) => (segment.toolCall?.name === 'search' ? { label: 'Search', details: true, open: { label: 'Open it', onOpen() {} } } : undefined));
        viewport.append(document.createElement('aparte-scroll-rail'));
        inComposer('aparte-composer-add-attachment', 'aparte-approval-mode', 'aparte-reasoning-selector', 'aparte-dictation');
        if (!composer().querySelector('aparte-composer-attachments')) composer().prepend(document.createElement('aparte-composer-attachments'));
        const starters = make<HTMLElement & { suggestions: unknown }>('aparte-suggestions');
        composer().prepend(starters);
        starters.suggestions = ['One', 'Two'];
        (composer() as HTMLElement & { addAttachments(files: File[]): void }).addAttachments([new File(['x'], 'a.txt', { type: 'text/plain' })]);
        slash();
        await drawn();
        beside(panel(), view(), diff(), gauge(), views('terminal', 'browser', 'notes'), launcher());
        // A summary the gauge can ask for, and a passage that can be quoted.
        config.setCompactor({ compact: () => new Promise(() => {}), settled: async () => {}, preview: () => ({ messages: 4, tokens: 5200 }) } as unknown as Parameters<typeof config.setCompactor>[0]);
        core.setupQuoteSelection();
    },
};

export interface Places {
    /** Puts one of the places below, by its name. */
    put(name: string): Promise<void>;
    /** The last one put, once it is there; or what went wrong. */
    placed: string | null;
    /** Takes away what `put` put, and any word a test changed. */
    clear(): Promise<void>;
    count: typeof count;
    ours: string[];
    /** What was asked of the app, one line an act. */
    acts: string[];
    /** The file being made is there. */
    make(): void;
}
declare global {
    interface Window { places: Places }
}

const acts: string[] = [];
const { config } = window.realchat;
const words = config.getLocale();
documents(true);
setupMediaCard({ variant: 'strip' });
setupPlaceCard();
setupProductCard({ actions: () => [{ label: 'Compare', id: 'compare' }] });
setupSubagents();
setupTerminal({ tool: 'run_command', open: true });
setupApproval({ classify: { exec: ['run_command'] } });
// A microphone that is there in every browser, and opens none.
setupSpeech({ engine: { supported: () => true, start: async () => ({ ended: new Promise(() => {}), finish() {} }) } });
config.setBubbleActions({ copy: true, edit: true, retry: true, feedback: true, feedbackReasons: ['Too long', 'Wrong'] });
config.setHostHandlers({ attachmentPreview: true });
// One source of pictures is the app's; any other waits for the reader.
config.setImagePolicy(['https://pictures.example']);

// A model that can carry on a reply cut short: Continue is offered for no other.
config.registerAIProvider(Object.assign(createScenarioProvider({ id: 'goes-on', turns: ['and goes on.'], pacing: { chunk: 6, delay: 260 } }), { continueRequest: (request: AparteChatRequest) => request }));
config.registerAIProvider(createScenarioProvider({ id: 'writes', turns: [`<artifact type="html" title="Page"><p>${'half '.repeat(60)}</p></artifact>`], pacing: { chunk: 160, delay: 120_000 } }));

const say = (type: string, what: (detail: Loose) => string): void => addEventListener(type, (e) => { acts.push(what((e as CustomEvent<Loose>).detail ?? {})); });
say('aparte-artifact-open', () => 'open');
say('aparte-artifact-version-change', ({ version }) => `version ${String(version)}`);
say('aparte-artifact-panel-close', () => 'close');
say('aparte-subagent-view-close', () => 'close');
say('aparte-diff-comment', ({ text }) => `comment: ${String(text)}`);
say('aparte-continue', () => 'continue');
say('aparte-feedback-reason', ({ reason }) => `reason: ${String(reason)}`);
say('aparte-approval-mode-change', ({ mode }) => `mode: ${String(mode)}`);
// What a browser keeps for itself: the clipboard, and a file that goes to the disk.
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { acts.push(`copy: ${text}`); } } });
const press = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download) acts.push(`download: ${this.download}`);
    else press.call(this);
};

window.places = {
    placed: null,
    async put(name) {
        window.places.placed = null;
        try {
            const place = PLACES[name];
            if (!place) throw new Error(`no place is called "${name}"`);
            await place();
            window.places.placed = name;
        } catch (error) {
            window.places.placed = String(error);
        }
    },
    async clear() {
        const { frame, show } = window.realchat;
        const field = composer() as HTMLElement & { streaming: boolean; cancel(): void };
        // Its end is written a turn later: messages handed before it would be written over in a framework.
        if (field.streaming) { field.cancel(); await frame(); await frame(); }
        host?.remove();
        host = null;
        document.body.style.paddingInlineEnd = '';
        for (const el of field.querySelectorAll('aparte-approval-mode, aparte-triggers, aparte-dictation')) el.remove();
        show([]);
        config.setLocale(words); // a test may have changed one
    },
    count, ours: Object.keys(OURS), acts,
    make: () => made?.(),
};
