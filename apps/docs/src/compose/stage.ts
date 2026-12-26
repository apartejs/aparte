/**
 * The chat of `/compose/`, in a frame: the page says what it should be, and this puts it on a real `<aparte-chat>`. The same
 * file runs in aparté's frame and in the shadcn/ui and Angular Material apps (`?state=compose`, home/scene.ts), so what a
 * person sees is drawn by the components they chose.
 */
import { AparteClient, aparteGlobalConfig as config, requestUserInput } from '@aparte/core/all';
import type { AparteChat, AparteChatViewport, AparteMessage } from '@aparte/core';
import { setupTerminal } from '@aparte/plugin-terminal';
import { place } from '../home/data';
import { actions, colourSheet, COLOURS, DEFAULTS, variables, type Colour, type Light, type Settings } from './settings';

/** What the chat is doing while its look is tried. */
export type Moment = 'talk' | 'empty' | 'ask';
export interface Order { settings: Settings; moment: Moment }
/** What the chat wears, said back: the light it is in, and each colour of it; none where the look draws nothing. */
export interface Worn { light: Light; colours: Partial<Record<Colour, string>> }

const now = Date.now();
const step = (id: string, name: string, input: Record<string, unknown>) => ({ id, type: 'tool_call', status: 'resolved', toolCall: { id, name, input }, result: 'ok' });
const TALK = [
    { id: 'u1', role: 'user', content: 'Is it good walking weather in Brennick tomorrow? And where do we eat?', timestamp: now - 180_000 },
    { id: 'a1', role: 'assistant', content: '', timestamp: now - 170_000, segments: [
        step('s1', 'read_forecast', { of: 'Brennick, tomorrow' }),
        step('s2', 'check_tides', { of: 'the shore loop' }),
        { id: 't1', type: 'text', content: 'Yes, in the morning. It stays dry until **two**, and the shore loop takes three hours.\n\nFor lunch, this one has a table by the window:' },
        { ...step('p1', 'get_place', { name: 'the Pier Café' }), structuredResult: place() },
    ] },
] as unknown as AparteMessage[];

/** What an agent has done by then: it read, it ran two commands, and one of them failed. */
const run = (id: string, command: string, output: string, exitCode: number) => ({
    id, type: 'tool_call', status: exitCode ? 'failed' : 'resolved', toolCall: { id, name: 'run_command', input: { command } }, result: output, structuredResult: { output, exitCode },
});
const WORK = [
    { id: 'u1', role: 'user', content: 'Two tests fail since Monday. Find why.', timestamp: now - 180_000 },
    { id: 'a1', role: 'assistant', content: '', timestamp: now - 170_000, segments: [
        step('s1', 'read_file', { of: 'src/parse.ts' }),
        run('c1', 'pnpm build', '\x1b[36mvite v6.4.3 \x1b[32mbuilding for production...\x1b[39m\n\x1b[32m✓\x1b[39m 312 modules transformed.\n\x1b[32m✓ built in 1.24s\x1b[39m', 0),
        run('c2', 'pnpm test', ' \x1b[32m✓\x1b[39m src/format.test.ts (6 tests)\n\x1b[30;41m FAIL \x1b[0m parse > reads decimal hours\n\x1b[31mAssertionError: expected 60 to be 90\x1b[39m', 1),
        { id: 't1', type: 'text', content: 'The build is clean. `parse` drops what follows the point: **1.5h** is read as one hour.' },
    ] },
] as unknown as AparteMessage[];

const SET = ['--aparte-font-family', '--aparte-radius-unit', '--aparte-space-unit', '--aparte-font-scale', '--aparte-message-user-align', '--aparte-message-user-direction', '--aparte-message-user-header', '--aparte-message-user-max-width', '--aparte-message-assistant-header'];

const sheet = document.head.appendChild(document.createElement('style'));
const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
/** A colour as a screen shows it on a ground, `#rrggbb`: a look may write it in any space, and see-through. */
function shown(colour: string, ground: string): string {
    if (!dot) return ground;
    for (const fill of [ground, colour]) { dot.fillStyle = fill; dot.fillRect(0, 0, 1, 1); }
    return `#${[...dot.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function worn(chat: HTMLElement, light: Light): Worn {
    const own = getComputedStyle(chat), probe = chat.appendChild(document.createElement('i'));
    const read = (name: string): string => { probe.style.color = ''; probe.style.color = `var(${name})`; return getComputedStyle(probe).color; };
    const ground = shown(read(COLOURS.ground.to), '#ffffff');
    const colours = Object.fromEntries(Object.entries(COLOURS).filter(([, { to }]) => own.getPropertyValue(to).trim() !== '').map(([name, { to }]) => [name, shown(read(to), ground)]));
    probe.remove();
    return { light, colours };
}

let drawn = '';
let noTerminal: (() => void) | null = null;
let asked: AbortController | null = null;

function apply({ settings: s, moment }: Order): void {
    const root = document.documentElement;
    const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset['theme'] = root.dataset['aparteTheme'] = dark ? 'dark' : 'light';
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    if (s.kit === 'aparte' && s.skin) root.dataset['aparteSkin'] = s.skin;
    else delete root.dataset['aparteSkin'];
    if (s.kit === 'aparte' && s.palette) root.dataset['apartePalette'] = s.palette;
    else delete root.dataset['apartePalette'];

    config.setBubbleActions({ copy: false, retry: false, edit: false, feedback: false, ...Object.fromEntries(actions(s).map((name) => [name, true])) });
    config.setTurnSummary(s.fold);
    if (s.terminal) noTerminal ??= setupTerminal({ tool: 'run_command' });
    else { noTerminal?.(); noTerminal = null; }
    config.setAvatarProvider(s.avatar ? { render: (role, host) => { host.textContent = role === 'assistant' ? 'A' : 'Y'; } } : null);

    // Another chat only when its content changes: a colour or a corner moves on the one that is there.
    const wanted = JSON.stringify([moment, s.centre, s.welcome, s.avatar, s.terminal]);
    const app = document.getElementById('app')!;
    if (wanted !== drawn) {
        drawn = wanted;
        asked?.abort();
        asked = null;
        app.className = 'scene scene--compose';
        app.innerHTML = `<div class="scene__chat">${s.terminal ? '<aparte-split position="58" breakpoint="36rem" label="Resize the chat and its commands"><aparte-chat id="chat"></aparte-chat><aparte-terminal for="chat"></aparte-terminal></aparte-split>' : '<aparte-chat id="chat"></aparte-chat>'}</div>`;
        const chat = app.querySelector<AparteChat>('aparte-chat')!;
        if (s.welcome.trim()) {
            const words = document.createElement('div'), title = document.createElement('h2');
            words.slot = 'empty-state';
            words.className = 'aparte-empty aparte-empty--welcome';
            title.className = 'aparte-empty__title';
            title.textContent = s.welcome;
            words.append(title);
            // The chat has its parts by now: the welcome goes where it puts one it finds on arriving, over the message box.
            chat.querySelector('aparte-chat-viewport')!.after(words);
        }
        if (moment !== 'empty') chat.querySelector<AparteChatViewport>('aparte-chat-viewport')?.setMessages(s.terminal ? WORK : TALK);
        if (moment === 'ask') {
            asked = new AbortController();
            void requestUserInput(s.terminal ? {
                kind: 'approval', target: chat, signal: asked.signal, message: 'Allow this command?', details: 'pnpm add -D decimal.js',
                options: [{ value: 'yes', label: 'Allow', tone: 'affirm' }, { value: 'no', label: 'Deny', tone: 'deny' }],
            } : {
                kind: 'approval', target: chat, signal: asked.signal, message: 'Book the Pier Café?', details: 'Tomorrow at 13:00, two people\nBy the window, free to cancel until noon',
                options: [{ value: 'yes', label: 'Book it', tone: 'affirm' }, { value: 'no', label: 'Not now', tone: 'deny' }],
            }).catch(() => undefined);
        }
    }
    const chat = app.querySelector<AparteChat>('aparte-chat')!;
    chat.toggleAttribute('center-empty', s.centre);
    chat.toggleAttribute('attachments', s.attach);
    chat.setAttribute('composer-layout', s.composer);
    chat.setAttribute('message-layout', s.messages);
    if (s.placeholder) chat.setAttribute('placeholder', s.placeholder);
    else chat.removeAttribute('placeholder');
    const values = variables(s);
    for (const name of SET) {
        if (values[name]) chat.style.setProperty(name, values[name]);
        else chat.style.removeProperty(name);
    }
    // The very sheet the page prints. The frame always says its light, so the machine's is already in it.
    sheet.textContent = colourSheet({ ...s, theme: 'light' });
    document.head.append(sheet);
    if (parent !== window) parent.postMessage({ aparteCompose: worn(chat, dark ? 'dark' : 'light') }, location.origin);
}

export async function compose(): Promise<void> {
    config.registerToolDisplay('read_forecast', { label: 'Read the forecast', summary: (segment) => String(segment.toolCall.input['of']) });
    config.registerToolDisplay('read_file', { label: 'Read', summary: (segment) => String(segment.toolCall.input['of']) });
    config.registerToolDisplay('check_tides', { label: 'Checked the tides', summary: (segment) => String(segment.toolCall.input['of']) });
    if (!document.getElementById('app')) document.body.append(Object.assign(document.createElement('div'), { id: 'app' }));
    await customElements.whenDefined('aparte-chat');
    apply({ settings: DEFAULTS, moment: 'talk' });
    new AparteClient().start();
    addEventListener('message', (event) => {
        if (event.source === parent && event.origin === location.origin && event.data?.aparteCompose) apply(event.data.aparteCompose as Order);
    });
    document.documentElement.dataset['step'] = 'compose';
    if (parent !== window) parent.postMessage({ aparteCompose: 'ready' }, location.origin);
}
