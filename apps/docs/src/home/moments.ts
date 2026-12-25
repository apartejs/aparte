/**
 * The pieces of the home page: each one a real component of the library, playing a short loop.
 *
 * `mount(name, host)` draws a piece; `play()` runs its loop, `pause()` holds it where it is, `still()` shows its best
 * moment, which is all that a reader who asked for less motion sees. `aim` says which part is acting, so the page can
 * light the line of code that part comes from.
 */
import { APARTE_DEFAULT_LOCALE, AparteClient, AparteDirectTransport, aparteGlobalConfig as config, requestUserInput } from '@aparte/core';
import type { AparteChat, AparteChatBubble, AparteChatViewport, AparteComposer, AparteSegment } from '@aparte/core';
import { setupOrderCard } from '@aparte/plugin-cards/order';
import { setupScoreCard } from '@aparte/plugin-cards/score';
import { setupWeatherCard } from '@aparte/plugin-cards/weather';
import '@aparte/plugin-diff';
import type { AparteDiff } from '@aparte/plugin-diff';
import '@aparte/plugin-model-selector';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
import { setupSubagents } from '@aparte/plugin-subagents';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { showcase } from '@aparte/provider-scenario/showcase';
import { tomorrowAt, weather } from './data';
import { SKINS, type Skin } from './skins';

export type Aim = (target: Element | null) => void;
export interface Moment {
    play(): void;
    pause(): void;
    still(): Promise<void>;
    /** The chat that changes clothes, and it alone. */
    wear?(skin: Skin): void;
}
interface Piece {
    loop(clock: Clock, aim: Aim): Promise<void>;
    still(): Promise<void>;
    /** Its tallest moment, held by a twin nobody sees: the page keeps that room, so nothing under a piece moves while it plays. */
    tallest?(): Promise<void>;
    wear?(skin: Skin): void;
}

class Stopped extends Error {}
/** Time that only passes while the piece is on the screen. */
class Clock {
    running = false;
    over = false;
    async wait(ms: number): Promise<void> {
        let left = ms, last = performance.now();
        while (left > 0) {
            await new Promise((done) => { setTimeout(done, Math.min(40, left)); });
            if (this.over) throw new Stopped();
            const now = performance.now();
            if (this.running && !document.hidden) left -= Math.min(now - last, 80);
            last = now;
        }
        if (this.over) throw new Stopped();
    }
}

const icon = (paths: string) => (): string => `<svg class="aparte-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
let ready = false;
function setup(): void {
    if (ready) return;
    ready = true;
    setupStreamingMarkdownProvider();
    setupWeatherCard({ tool: 'get_weather', variant: 'hero' });
    setupOrderCard({ tool: 'book_table', variant: 'confirmation' });
    setupScoreCard({ tool: 'get_match' });
    setupSubagents();
    config.registerAIProvider(createScenarioProvider({ id: 'demo', name: 'Demo', models: [{ id: 'large', name: 'Large' }, { id: 'fast', name: 'Fast' }], scenarios: showcase }));
    config.setModelConfig({ defaultProvider: 'demo', defaultModel: 'large' });
    config.setTransport(new AparteDirectTransport({ byok: true }));
    config.setLocale({ ...APARTE_DEFAULT_LOCALE, tag: 'en-GB' });
    config.registerIcons({
        train: icon('<rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14M9 20l1.5-4M15 20l-1.5-4M9 13h.01M15 13h.01"/>'),
        bed: icon('<path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.6"/>'),
        fork: icon('<path d="M7 3v7a2 2 0 0 0 2 2M5 3v5a4 4 0 0 0 2 3.5V21M9 3v5M17 3c-2 1-3 3.5-3 6.5V13h3m0-10v18"/>'),
    });
    for (const [name, glyph] of [['Trains', 'train'], ['Stay', 'bed'], ['Dinner', 'fork']] as const) config.registerToolDisplay(name, { icon: glyph });
    config.registerToolDisplay('find_table', { label: 'Found a table', icon: 'fork', summary: (segment) => String(segment.toolCall.input['at']) });
    for (const [name, key] of [['search_trains', 'from'], ['search_rooms', 'near'], ['search_tables', 'at']] as const) config.registerToolSummary(name, (segment) => String(segment.toolCall.input[key]));
}

/** One bubble, with no chat around it. */
function bubble(host: Element, streaming = false): AparteChatBubble {
    const one = document.createElement('aparte-chat-bubble') as AparteChatBubble;
    one.setAttribute('message-id', `home-${++count}`);
    one.dataset['role'] = 'assistant';
    one.toggleAttribute('streaming', streaming);
    host.replaceChildren(one);
    return one;
}
let count = 0;

/** A reply as it comes: a few letters at a time, and a bold word in one go, so its marks are never seen. */
const words = (text: string, size = 3): string[] => text.split(/(\*\*[^*]+\*\*)/).flatMap((part) => (part.startsWith('**') ? [part] : part.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []));
const until = async (find: () => unknown): Promise<void> => { for (let i = 0; i < 60 && !find(); i++) await new Promise((done) => { setTimeout(done, 25); }); };
// ── People write ────────────────────────────────────────────────────────────────────────────

function composer(host: HTMLElement): Piece {
    host.innerHTML = `<aparte-composer placeholder="Ask anything"><div class="aparte-composer-shell">
        <aparte-composer-attachments></aparte-composer-attachments><aparte-composer-input></aparte-composer-input>
        <div class="aparte-composer-row"><aparte-composer-add-attachment accept=".pdf,image/*"></aparte-composer-add-attachment>
            <aparte-composer-toolbar><aparte-model-selector auto-select placeholder="Model"></aparte-model-selector></aparte-composer-toolbar><aparte-composer-send></aparte-composer-send></div>
    </div></aparte-composer>`;
    const box = host.firstElementChild as AparteComposer;
    const text = 'Compare these two quotes and tell me which one to sign.';
    const files = (): File[] => ['harlow-quote.pdf', 'brightline-quote.pdf'].map((name, i) => new File(['x'.repeat(48_000 + i * 13_000)], name, { type: 'application/pdf' }));
    const part = (tag: string): Element | null => box.querySelector(`aparte-composer-${tag}`);
    const empty = (): void => { box.clearAttachments(); box.setValue(''); };
    return {
        async loop(clock, aim) {
            const [first, second] = files() as [File, File];
            empty();
            aim(part('attachments'));
            await clock.wait(700);
            box.addAttachments([first]);
            await clock.wait(420);
            box.addAttachments([second]);
            await clock.wait(650);
            aim(part('input'));
            for (let i = 1; i <= text.length; i++) { box.setValue(text.slice(0, i)); await clock.wait(text[i - 1] === ' ' ? 62 : 34); }
            await clock.wait(450);
            aim(part('send'));
            await clock.wait(1500);
            empty();
            await clock.wait(900);
            aim(null);
            await clock.wait(500);
        },
        async still() { empty(); box.addAttachments(files()); box.setValue(text); },
        async tallest() { box.addAttachments(files()); box.setValue(text); },
    };
}

// ── It asks before it acts ──────────────────────────────────────────────────────────────────

function approval(host: HTMLElement): Piece {
    host.innerHTML = `<aparte-chat id="home-ask-${++count}"><aparte-chat-viewport></aparte-chat-viewport>
        <aparte-composer placeholder="Ask anything"><div class="aparte-composer-shell"><aparte-composer-input></aparte-composer-input><div class="aparte-composer-row"><aparte-composer-send></aparte-composer-send></div></div></aparte-composer>
        <aparte-elicitation></aparte-elicitation></aparte-chat><div class="moment__after"></div>`;
    const chat = host.firstElementChild as AparteChat, after = host.lastElementChild as HTMLElement;
    let asked: AbortController | null = null;
    const ask = async (): Promise<void> => {
        asked?.abort();
        asked = new AbortController();
        void requestUserInput({
            kind: 'approval', target: chat, signal: asked.signal, message: 'Book the Pier Café?',
            details: 'Tomorrow at 13:00, two people\nBy the window, free to cancel until noon',
            options: [{ value: 'yes', label: 'Book it', tone: 'affirm' }, { value: 'no', label: 'Not now', tone: 'deny' }],
        }).catch(() => undefined);
        await until(() => chat.querySelector('.aparte-approval-option'));
    };
    const book = (): void => {
        bubble(after).setSegments([{
            id: 's', type: 'tool_call', status: 'resolved', toolCall: { id: 't', name: 'book_table', input: {} }, result: 'Booked',
            structuredResult: { kind: 'booking', title: 'The Pier Café', reference: 'PC-4827', status: 'confirmed', booking: { start: tomorrowAt(13), location: '2 Pier Road, Brennick', guests: 2 }, facts: [{ label: 'Table', value: 'By the window' }] },
        } as AparteSegment]);
    };
    return {
        async loop(clock, aim) {
            host.dataset['step'] = 'ask';
            after.replaceChildren();
            await ask();
            aim(chat.querySelector('.aparte-elic-panel'));
            await clock.wait(2600);
            chat.querySelector('.aparte-approval-option')?.setAttribute('data-pressed', '');
            await clock.wait(320);
            book();
            host.dataset['step'] = 'done';
            aim(after);
            await clock.wait(3600);
            aim(null);
            host.dataset['step'] = 'off';
            await clock.wait(500);
        },
        async still() { host.dataset['step'] = 'ask'; await ask(); },
        async tallest() { await ask(); book(); },
    };
}

// ── It answers with cards ───────────────────────────────────────────────────────────────────

function card(host: HTMLElement): Piece {
    host.innerHTML = '<div data-one></div><div data-two></div>';
    const [one, two] = [...host.children] as [HTMLElement, HTMLElement];
    const result = (name: string, structuredResult: unknown): AparteSegment[] => [{ id: name, type: 'tool_call', status: 'resolved', toolCall: { id: name, name, input: {} }, result: 'ok', structuredResult } as AparteSegment];
    bubble(one).setSegments(result('get_weather', weather()));
    const game = bubble(two);
    const score = (home: number, clock: number): void => game.setSegments(result('get_match', {
        home: { name: 'Northport FC', shortName: 'NPT', color: '#c8102e', score: home }, away: { name: 'Riverside United', shortName: 'RIV', color: '#1d4ed8', score: 1 },
        status: 'live', clock, sport: 'football', competition: 'Coastal League', round: 'Matchday 12', venue: 'Harbour Ground',
    }));
    score(1, 66);
    host.dataset['step'] = 'one';
    return {
        async loop(clock, aim) {
            host.dataset['step'] = 'one';
            aim(one);
            await clock.wait(3800);
            score(1, 66);
            host.dataset['step'] = 'two';
            aim(two);
            await clock.wait(1400);
            score(1, 67);
            await clock.wait(900);
            score(2, 67);
            await clock.wait(1600);
            score(2, 68);
            await clock.wait(1500);
            aim(null);
            host.dataset['step'] = 'off';
            await clock.wait(420);
        },
        async still() { host.dataset['step'] = 'one'; },
    };
}

// ── Every fact keeps its source ─────────────────────────────────────────────────────────────

function sources(host: HTMLElement): Piece {
    const reply = bubble(host, true);
    const text = 'The sky is blue because air scatters short wavelengths more than long ones: **Rayleigh scattering**.\n\nSunsets are red for the same reason, through more air.';
    const cited = {
        isStreaming: false,
        sources: [
            { id: 'w', url: 'https://en.wikipedia.org/wiki/Rayleigh_scattering', title: 'Rayleigh scattering', snippet: 'Scattering of light by particles much smaller than its wavelength.' },
            { id: 'n', url: 'https://spaceplace.nasa.gov/blue-sky/', title: 'Why is the sky blue?', snippet: 'Blue light is scattered in all directions by the tiny molecules of air.' },
            { id: 'b', url: 'https://www.britannica.com/science/sunset', title: 'Sunset', snippet: 'The daily disappearance of the Sun below the horizon.' },
        ],
        citations: [{ end: text.indexOf('**.') + 3, sources: ['w', 'n'] }, { end: text.length, sources: ['b'] }],
    };
    return {
        async loop(clock, aim) {
            reply.setSegments([{ id: 'text', type: 'text', content: '' }]);
            reply.setAttribute('streaming', '');
            aim(host);
            for (const word of words(text)) { reply.appendToSegment('text', word); await clock.wait(24); }
            reply.updateSegment('text', cited);
            reply.removeAttribute('streaming');
            await clock.wait(900);
            const chip = host.querySelector<HTMLElement>('.aparte-citation');
            chip?.click();
            await clock.wait(3400);
            chip?.click();
            aim(null);
            await clock.wait(700);
        },
        async still() { reply.setSegments([{ id: 'text', type: 'text', content: text, ...cited }]); reply.removeAttribute('streaming'); },
        async tallest() { reply.setSegments([{ id: 'text', type: 'text', content: text, ...cited }]); reply.removeAttribute('streaming'); },
    };
}

// ── You comment, the agent reads ────────────────────────────────────────────────────────────

function diff(host: HTMLElement): Piece {
    host.innerHTML = '<aparte-diff commentable></aparte-diff>';
    const view = host.firstElementChild as AparteDiff;
    const line = (code: string[], file: string[]): string => [...file.slice(0, 3), ...code, ...file.slice(3), ''].join('\n');
    const around = ['export function parse(input: string) {', '  let total = 0;', '  for (const [, amount, unit] of match(input)) {'];
    const note = 'Keep the fraction: 1.5h is ninety minutes.';
    const fresh = (): void => {
        view.comments = [];
        view.diff = {
            path: 'src/parse.ts',
            before: line(['    total += parseInt(amount, 10) * UNITS[unit];'], [...around, '  }', '  return total;', '}']),
            after: line(['    total += Number(amount) * UNITS[unit];'], [...around, '  }', '  if (!total) throw new RangeError(input);', '  return total;', '}']),
        };
    };
    const open = (): void => { [...view.querySelectorAll<HTMLElement>('button.aparte-diff-line__gutter')].find((g) => /Number\(amount\)/.test(g.parentElement?.textContent ?? ''))?.click(); };
    view.addEventListener('aparte-diff-comment', (event) => { view.comments = [...view.comments, { ...(event as CustomEvent).detail, state: 'sent' }]; });
    return {
        async loop(clock, aim) {
            fresh();
            aim(view);
            await clock.wait(1900);
            open();
            await clock.wait(350);
            const field = view.querySelector<HTMLTextAreaElement>('textarea');
            if (field) {
                field.blur();
                for (let i = 1; i <= note.length; i++) { field.value = note.slice(0, i); await clock.wait(30); }
                field.dispatchEvent(new Event('input', { bubbles: true }));
                await clock.wait(700);
                view.querySelector<HTMLElement>('.aparte-diff-form__submit [data-aparte-part]')?.click();
            }
            await clock.wait(3400);
            aim(null);
            await clock.wait(500);
        },
        async still() { fresh(); view.comments = [{ path: 'src/parse.ts', side: 'new', startLine: 4, endLine: 4, text: note, state: 'sent' }]; },
        async tallest() { fresh(); await until(() => view.querySelector('button.aparte-diff-line__gutter')); open(); },
    };
}

// ── It works in a team ──────────────────────────────────────────────────────────────────────

function agents(host: HTMLElement): Piece {
    const reply = bubble(host);
    const CREW = [
        { name: 'Trains', task: 'Leeds to Brennick, Saturday', tool: 'search_trains', input: { from: '08:12, direct' }, took: 2600 },
        { name: 'Stay', task: 'One night by the harbour', tool: 'search_rooms', input: { near: 'Pier House, €96' }, took: 4300 },
        { name: 'Dinner', task: 'Saturday, somewhere quiet', tool: 'search_tables', input: { at: 'Ashgrove, 19:30' }, took: 5900 },
    ];
    const row = (i: number, state: 'start' | 'work' | 'done'): AparteSegment => {
        const { name, task, tool, input, took } = CREW[i]!, done = state === 'done', startedAt = 1_000_000;
        return {
            id: `agent-${i}`, type: 'subagent', isStreaming: !done, meta: { aparte: { startedAt, ...(done ? { endedAt: startedAt + took } : {}) } },
            subagent: {
                id: `agent-${i}`, name, description: task, status: done ? 'done' : 'running', ...(done ? { result: 'ok' } : {}),
                segments: state === 'start' ? [] : [{ id: `call-${i}`, type: 'tool_call', status: done ? 'resolved' : 'pending', toolCall: { id: `call-${i}`, name: tool, input }, ...(done ? { result: 'ok' } : {}) }],
            },
        } as AparteSegment;
    };
    const intro: AparteSegment = { id: 'intro', type: 'text', content: 'Three things to look up, so three sub-agents.' };
    const end = 'All set: the **08:12** train, a night at **Pier House**, dinner at **Ashgrove Kitchen**.';
    return {
        async loop(clock, aim) {
            const parts: AparteSegment[] = [intro];
            reply.setSegments([...parts]);
            aim(host);
            await clock.wait(700);
            for (let i = 0; i < 3; i++) { parts.push(row(i, 'start')); reply.setSegments([...parts]); await clock.wait(260); }
            await clock.wait(500);
            for (let i = 0; i < 3; i++) { parts[i + 1] = row(i, 'work'); reply.updateSegment(`agent-${i}`, row(i, 'work')); await clock.wait(320); }
            for (const [i, ms] of [1200, 1300, 1200].entries()) { await clock.wait(ms); parts[i + 1] = row(i, 'done'); reply.updateSegment(`agent-${i}`, row(i, 'done')); }
            await clock.wait(500);
            reply.setSegments([...parts, { id: 'end', type: 'text', content: '' }]);
            let said = '';
            for (const word of words(end)) { said += word; reply.updateSegment('end', { content: said }); await clock.wait(28); }
            await clock.wait(2800);
            aim(null);
            await clock.wait(500);
        },
        async still() { reply.setSegments([intro, row(0, 'done'), row(1, 'done'), row(2, 'work')]); },
        async tallest() { reply.setSegments([intro, row(0, 'work'), row(1, 'work'), row(2, 'work'), { id: 'end', type: 'text', content: end }]); },
    };
}

// ── The whole chat, twice: the one the code gives, and the one that changes clothes ─────────

/** What the code beside it draws: an empty `<aparte-chat>`, the scripted model, the client. */
function whole(host: HTMLElement): Piece {
    const id = `home-whole-${++count}`;
    host.innerHTML = `<div class="moment__app"><header class="aparte-app-header"><span class="aparte-app-header__title">Your app</span></header><aparte-chat id="${id}" center-empty placeholder="Ask anything"><div slot="empty-state" class="aparte-empty aparte-empty--welcome"><h2 class="aparte-empty__title">Ask me anything</h2></div></aparte-chat></div>`;
    const chat = host.querySelector('aparte-chat') as AparteChat;
    new AparteClient({ scopeToTargetId: id }).start();
    const question = 'Why is the sky blue?';
    return {
        async loop(clock) {
            chat.querySelector<AparteChatViewport>('aparte-chat-viewport')?.setMessages([]);
            await clock.wait(1400);
            const box = chat.querySelector<AparteComposer>('aparte-composer');
            if (!box) return;
            for (let i = 1; i <= question.length; i++) { box.setValue(question.slice(0, i)); await clock.wait(36); }
            await clock.wait(380);
            let over = false;
            chat.addEventListener('aparte-message-done', () => { over = true; }, { once: true });
            box.submit();
            for (let i = 0; i < 100 && !over; i++) await clock.wait(200);
            await clock.wait(6500);
        },
        async still() { /* empty, and yours to write to */ },
    };
}

function skins(host: HTMLElement): Piece {
    const id = `home-skins-${++count}`;
    host.innerHTML = `<div class="moment__app"><header class="aparte-app-header"><span class="aparte-app-header__title">A day in Brennick</span></header><aparte-chat id="${id}"><aparte-chat-viewport></aparte-chat-viewport>
        <aparte-composer placeholder="Ask anything"><div class="aparte-composer-shell"><aparte-composer-attachments></aparte-composer-attachments><aparte-composer-input></aparte-composer-input>
            <div class="aparte-composer-row"><aparte-composer-add-attachment></aparte-composer-add-attachment><aparte-composer-toolbar><aparte-model-selector auto-select placeholder="Model"></aparte-model-selector></aparte-composer-toolbar><aparte-composer-send></aparte-composer-send></div>
        </div></aparte-composer><aparte-elicitation></aparte-elicitation></aparte-chat></div>`;
    const app = host.firstElementChild as HTMLElement, chat = host.querySelector('aparte-chat') as AparteChat, view = chat.querySelector('aparte-chat-viewport') as AparteChatViewport;
    new AparteClient({ scopeToTargetId: id }).start();
    let filled = false;
    const fill = async (): Promise<void> => {
        if (filled) return;
        filled = true;
        // The panel takes the focus when it opens, which is right in an app. Here it opens by itself, under a reader who is
        // elsewhere on the page, and would bring them to it: what is inert takes no focus.
        host.inert = true;
        view.setMessages([
            { id: 'u1', role: 'user', content: 'Plan a day by the sea for two.', timestamp: Date.now() - 50_000 },
            { id: 'a1', role: 'assistant', content: '', timestamp: Date.now(), segments: [
                { id: 'r', type: 'tool_call', status: 'resolved', toolCall: { id: 'r', name: 'find_table', input: { at: 'by the harbour' } }, result: 'ok' },
                { id: 't', type: 'text', content: 'Lunch at the **Pier Café**, by the window. I can book it now.' },
            ] },
        ]);
        void requestUserInput({
            kind: 'approval', target: chat, message: 'Book the Pier Café?', details: 'Tomorrow at 13:00, two people',
            options: [{ value: 'yes', label: 'Book it', tone: 'affirm' }, { value: 'no', label: 'Not now', tone: 'deny' }],
        }).then((answer) => {
            if (answer.action !== 'accept') return;
            const no = (answer.content as Record<string, unknown> | undefined)?.['option'] === 'no';
            view.appendMessage({ id: `a${++count}`, role: 'assistant', timestamp: Date.now(), content: no ? 'Fine, nothing is booked. Write to me when you know.' : 'Booked: tomorrow at 13:00, by the window. Now pick another look, or write to me.' });
        }).catch(() => undefined);
        await until(() => chat.querySelector('.aparte-approval-option'));
        // Longer than a button waits for the focus it was promised.
        await new Promise((done) => { setTimeout(done, 700); });
        host.inert = false;
    };
    const wear = (skin: Skin): void => {
        for (const one of [host, app]) {
            if (skin.id) one.dataset['aparteSkin'] = skin.id;
            else delete one.dataset['aparteSkin'];
            one.dataset['aparteTheme'] = skin.theme;
        }
        host.dispatchEvent(new CustomEvent('home-skin', { bubbles: true, detail: skin }));
    };
    let at = 0;
    return {
        wear(skin) { at = SKINS.indexOf(skin); void fill(); wear(skin); },
        async loop(clock) {
            if (!filled) { wear(SKINS[0]!); await fill(); }
            await clock.wait(2400);
            at = (at + 1) % SKINS.length;
            const curve = 'cubic-bezier(.2,.9,.25,1)';
            const out = app.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.985)' }], { duration: 160, fill: 'forwards', easing: curve });
            await out.finished;
            wear(SKINS[at]!);
            out.cancel();
            app.animate([{ opacity: 0, transform: 'scale(1.015)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: curve });
        },
        async still() { wear(SKINS[at]!); await fill(); },
    };
}

const PIECES: Record<string, (host: HTMLElement) => Piece> = { composer, approval, card, sources, diff, agents, whole, skins };

/** Draws a piece in its host. `live`: the reader may use it, and it stops playing as soon as they do. */
export function mount(name: string, host: HTMLElement, { live = false, aim = (): void => undefined }: { live?: boolean; aim?: Aim } = {}): Moment {
    const build = PIECES[name];
    if (!build) throw new Error(`The home page has no piece called "${name}".`);
    setup();
    host.classList.add('moment', `moment--${name}`);
    const box = host.appendChild(document.createElement('div'));
    box.className = 'moment__box';
    // Nothing to press in a piece that plays by itself: it is a picture, and the text beside it says what it shows.
    box.inert = !live;
    if (!live) box.setAttribute('aria-hidden', 'true');
    const piece = build(box), clock = new Clock();
    if (piece.tallest) {
        const room = host.appendChild(document.createElement('div'));
        room.className = 'moment__box moment__room';
        room.inert = true;
        room.setAttribute('aria-hidden', 'true');
        void build(room).tallest!();
    }
    let held = false, going = false;
    const take = (): void => { held = true; clock.over = true; };
    if (live) for (const gesture of ['pointerdown', 'keydown']) box.addEventListener(gesture, (event) => { if (event.isTrusted) take(); }, true);
    const run = async (): Promise<void> => {
        if (going) return;
        going = true;
        try { for (;;) await piece.loop(clock, (target) => { if (clock.running) aim(target); }); } catch (error) { if (!(error instanceof Stopped)) console.error(`[home] ${name}`, error); }
        going = false;
    };
    return {
        play() { if (held) return; clock.running = true; void run(); },
        pause() { clock.running = false; },
        still: () => piece.still(),
        ...(piece.wear ? { wear(skin: Skin) { take(); piece.wear!(skin); } } : {}),
    };
}
