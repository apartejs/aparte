/**
 * The conversation the home page plays: one app, one script, any kit.
 *
 * The page shows it three times, drawn by three component libraries. `/preview/home/aparte/` runs it with aparté's own
 * look; the shadcn/ui and Angular Material apps of `apps/examples/` run this very file with their kit
 * (`scripts/build-home-kits.mjs`), and `scripts/shoot-home.mjs` photographs each of them at the same moments.
 *
 * `?state=` stops it at a moment (`empty`, `weather`, `approval`, `done`), or shows a question with its tabs (`ask`) or
 * the list of conversations (`list`), whose menus and dialogs are pictured too; `compose` hands the page to `/compose/`
 * (src/compose/stage.ts). Without it, the scene plays and says each
 * moment to the page around it, which turns the two pictures with it.
 */
import { APARTE_DEFAULT_LOCALE, AparteClient, AparteDirectTransport, aparteGlobalConfig as config, requestUserInput } from '@aparte/core/all';
import type { AparteChat, AparteComposer, AparteConversationList } from '@aparte/core';
import type { AparteKit } from '@aparte/core/kit';
import { setupOrderCard } from '@aparte/plugin-cards/order';
import { setupPlaceCard } from '@aparte/plugin-cards/place';
import { setupWeatherCard } from '@aparte/plugin-cards/weather';
import '@aparte/plugin-model-selector';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { place, tomorrowAt, weather } from './data';

const query = new URLSearchParams(location.search);
const state = query.get('state') ?? 'play';
const still = state !== 'play' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

const WEATHER = 'Is it good walking weather in Brennick tomorrow?';
const TABLE = 'Then book us lunch there.';

/** What the page around the frame hears, and what the photographs wait for. */
function say(step: string): void {
    document.documentElement.dataset['step'] = step;
    if (parent !== window) parent.postMessage({ aparteHome: step }, location.origin);
}

function wearTheme(theme: string): void {
    const root = document.documentElement;
    root.dataset['theme'] = root.dataset['aparteTheme'] = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
}

function wire(kit: AparteKit | undefined): void {
    if (kit) config.setKit(kit);
    setupStreamingMarkdownProvider();
    setupWeatherCard({ tool: 'get_weather', variant: 'compact' });
    setupPlaceCard({ tool: 'get_place', currencySymbol: '€', variant: 'compact' });
    setupOrderCard({ tool: 'book_table', variant: 'confirmation', mapInput: () => ({ kind: 'booking', title: 'The Pier Café' }) });
    config.setLocale({ ...APARTE_DEFAULT_LOCALE, tag: 'en-GB', approvalAsk: '{tool}?', approveTool: 'Book it', rejectTool: 'Not now', approvalInstructionPlaceholder: 'Or ask for something else…' });
    config.setBubbleActions({ copy: true, retry: true });

    config.registerAIProvider(createScenarioProvider({
        id: 'demo',
        name: 'Assistant',
        models: [{ id: 'large', name: 'Large' }, { id: 'fast', name: 'Fast' }],
        ...(still ? { pacing: 'instant' as const } : {}),
        scenarios: {
            default: 'Happy to. Tell me which day suits you, and I will look.',
            weather: { when: /weather/i, turn: [{ tool: 'get_weather', input: { city: 'Brennick' } }] },
            weathered: { after: 'get_weather', turn: 'Yes, in the morning: it stays dry until **two**, and the shore loop takes three hours.' },
            table: { when: /lunch|book|table/i, turn: [{ tool: 'get_place', input: { name: 'the Pier Café' } }] },
            found: { after: 'get_place', turn: [{ tool: 'book_table', input: { place: 'the Pier Café', time: '13:00', people: 2 } }] },
            booked: { after: 'book_table', turn: 'Done. You have the window table, and you can cancel until noon.' },
        },
    }));
    config.setModelConfig({ defaultProvider: 'demo', defaultModel: 'large' });
    config.setTransport(new AparteDirectTransport({ byok: true }));

    const inputSchema = { type: 'object' as const, properties: {} };
    config.registerTool({ name: 'get_weather', description: 'The weather tomorrow', inputSchema }, async (call) => ({ toolCallId: call.id, content: 'Dry for five hours.', structuredContent: weather() }));
    config.registerTool({ name: 'get_place', description: 'A place to eat', inputSchema }, async (call) => ({ toolCallId: call.id, content: 'One place.', structuredContent: place() }));
    config.registerTool({ name: 'book_table', description: 'Book a table', inputSchema, needsApproval: true }, async (call) => ({
        toolCallId: call.id,
        content: 'Booked.',
        structuredContent: { kind: 'booking', title: 'The Pier Café', reference: 'PC-4827', status: 'confirmed', booking: { start: tomorrowAt(13), location: '2 Pier Road, Brennick', guests: 2 }, facts: [{ label: 'Table', value: 'By the window' }] },
    }));
    config.registerToolDisplay('book_table', { label: 'Book', summary: () => 'the Pier Café', formatInput: () => 'Tomorrow at 13:00, two people\nBy the window, free to cancel until noon' });
}

const PANEL = `<header class="scene__bar"><b>Wayfarer</b><span>A day in Brennick</span></header><div class="scene__chat"><aparte-chat id="chat"></aparte-chat></div>`;
/** The list of conversations stands alone, as wide as a sidebar. */
const LIST = `<div class="scene__list"><aparte-conversation-list></aparte-conversation-list></div>`;
const PARTS = `<aparte-chat-viewport></aparte-chat-viewport>
<aparte-composer placeholder="Ask anything"><div class="aparte-composer-shell">
  <aparte-composer-attachments></aparte-composer-attachments>
  <aparte-composer-input></aparte-composer-input>
  <div class="aparte-composer-row">
    <aparte-composer-add-attachment accept=".pdf,.csv,.txt"></aparte-composer-add-attachment>
    <aparte-composer-toolbar><aparte-model-selector auto-select placeholder="Model"></aparte-model-selector></aparte-composer-toolbar>
    <aparte-composer-send></aparte-composer-send>
  </div>
</div></aparte-composer>
<aparte-elicitation></aparte-elicitation>`;

function draw(): HTMLElement {
    const app = document.getElementById('app') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'app' }));
    app.className = 'scene';
    app.innerHTML = state === 'list' ? LIST : PANEL.replace('</aparte-chat>', `${PARTS}</aparte-chat>`);
    const list = app.querySelector<AparteConversationList>('aparte-conversation-list');
    if (list) {
        const now = Date.now(), day = 86_400_000;
        list.conversations = [['A day in Brennick', 0], ['Two kitchen quotes', 0.02], ['Birthday dinner ideas', 1]].map(([title, ago], i) => ({ id: `c${i}`, title: String(title), updatedAt: now - Number(ago) * day }));
        list.setAttribute('active-id', 'c0');
    }
    return app;
}

/** The buttons of a kit come when its library renders them. */
async function until<T>(find: () => T | null | undefined): Promise<T> {
    for (let i = 0; i < 400; i++) {
        const found = find();
        if (found) return found;
        await sleep(25);
    }
    throw new Error('The home scene waited ten seconds for a control that did not come.');
}

/** A question the model asks, with a choice, a second tab and a field of its own. */
async function question(app: HTMLElement): Promise<void> {
    void requestUserInput({
        target: app.querySelector<AparteChat>('aparte-chat')!,
        message: '',
        schema: {
            type: 'object',
            properties: {
                pace: { type: 'enum', header: 'Pace', title: 'What sort of weekend?', options: [{ value: 'slow', label: 'Slow', description: 'One walk, long meals', recommended: true }, { value: 'full', label: 'Full days', description: 'Boats, museums, the lot' }], allowOther: true },
                days: { type: 'enum', multiple: true, header: 'Days', title: 'Which days?', options: [{ value: 'fri', label: 'Friday' }, { value: 'sat', label: 'Saturday' }, { value: 'sun', label: 'Sunday' }], allowOther: false },
            },
            required: ['pace', 'days'],
        },
    }).catch(() => undefined);
    await until(() => app.querySelector('.aparte-elic-panel button, .aparte-elic-panel [role="radio"]'));
    await sleep(300);
    (document.activeElement as HTMLElement | null)?.blur();
}

async function play(app: HTMLElement): Promise<void> {
    const chat = app.querySelector<AparteChat>('aparte-chat')!;
    const composer = app.querySelector<AparteComposer>('aparte-composer')!;
    // Whoever touches the chat takes it: the scene stops typing in their place.
    let taken = false;
    for (const gesture of ['pointerdown', 'keydown']) addEventListener(gesture, (event) => { if (event.isTrusted) taken = true; }, true);
    const pause = async (ms: number): Promise<boolean> => { if (!still) await sleep(ms); return !taken; };

    const ask = async (text: string): Promise<boolean> => {
        if (!still) for (let i = 1; i <= text.length; i++) { if (!(await pause(30))) return false; composer.setValue(text.slice(0, i)); }
        if (!(await pause(350))) return false;
        composer.setValue(text);
        composer.submit();
        return true;
    };
    const over = (): Promise<void> => new Promise((done) => { chat.addEventListener('aparte-message-done', () => done(), { once: true }); });

    say('ready');
    if (state === 'empty' || !(await pause(500))) return;
    let reply = over();
    if (!(await ask(WEATHER))) return;
    await reply;
    say('weather');
    if (state === 'weather' || !(await pause(1500))) return;
    reply = over();
    if (!(await ask(TABLE))) return;
    const yes = await until(() => [...app.querySelectorAll<HTMLElement>('.aparte-elic-panel button, .aparte-elic-panel [role="button"]')].find((b) => /Book it/.test(b.textContent ?? '')));
    await sleep(still ? 700 : 500);
    // Photographed, it is alone on its page, and the panel has the focus: no ring in the picture.
    if (still) (document.activeElement as HTMLElement | null)?.blur();
    say('approval');
    if (state === 'done') yes.click();
    const ends = reply.then(() => say('done'));
    if (state === 'done') await ends;
}

/** A panel that opens takes the focus, and in a frame that scrolls the page around it to the frame: not before the reader has touched it. */
function keepFocus(): void {
    if (parent === window) return;
    const { focus } = HTMLElement.prototype;
    let touched = false;
    for (const gesture of ['pointerdown', 'keydown']) addEventListener(gesture, () => { touched = true; }, { capture: true, once: true });
    HTMLElement.prototype.focus = function (options) { if (touched) focus.call(this, options); };
}

/** Draws the scene and plays it. `kit` draws the controls; without one, the one the page has set does. */
export async function begin(kit?: AparteKit): Promise<void> {
    keepFocus();
    if (state === 'compose') {
        wire(kit);
        return (await import('../compose/stage')).compose();
    }
    wearTheme(query.get('theme') === 'dark' ? 'dark' : 'light');
    addEventListener('message', (event) => { if (event.source === parent && event.data?.aparteTheme) wearTheme(event.data.aparteTheme === 'dark' ? 'dark' : 'light'); });
    wire(kit);
    const app = draw();
    new AparteClient().start();
    await customElements.whenDefined('aparte-chat');
    await document.fonts.ready;
    await sleep(60);
    if (state === 'ask') await question(app);
    else if (state !== 'list') await play(app);
    if (still) say('stop');
}
