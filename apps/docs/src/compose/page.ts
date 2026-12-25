/** `/compose/`: the form, the frame it dresses, and the code it writes. */
import { LOOKS, PALETTES } from '../home/looks';
import { files, SPEAKS, type Framework, type Kits } from './code';
import { contrast, inkOn, matching } from './colour';
import { DEFAULTS, fromQuery, isOn, STARTS, toQuery, type Colour, type Colours, type Settings, type Start } from './settings';
import type { Moment, Order, Worn } from './stage';

const root = document.querySelector<HTMLElement>('[data-compose]')!;
const form = root.querySelector<HTMLFormElement>('form')!, frame = root.querySelector<HTMLIFrameElement>('iframe')!;
const code = root.querySelector<HTMLElement>('.compose__code')!, said = root.querySelector<HTMLElement>('[data-said]')!;
const kits = JSON.parse(root.dataset['kits']!) as Kits;
const all = <E extends HTMLElement = HTMLElement>(css: string): E[] => [...root.querySelectorAll<E>(css)];

let settings: Settings = fromQuery(location.search, LOOKS.map(({ id }) => id), PALETTES.map(({ id }) => id));
/** Until somebody chooses a light, the chat has the page's: a white one does not open in a dark room. */
const START: Settings = { ...DEFAULTS, theme: document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light' };
if (!new URLSearchParams(location.search).has('theme')) settings.theme = START.theme;
/** The one light of a skin drawn in one: a palette brings it the other. */
const onlyLight = (s: Settings) => (s.kit === 'aparte' && !s.palette ? LOOKS.find(({ id }) => id === s.skin)?.only : undefined);
let moment: Moment = 'talk', ready = false;
/** The address says it, or the examples of the docs do (Tabs.astro), as long as the library is made for it. */
const KEPT = 'site-tabs:framework';
const kept = (): string | null => { try { return localStorage.getItem(KEPT); } catch { return null; } };
let framework: Framework = [new URLSearchParams(location.search).get('framework'), kept()].flatMap((name) => SPEAKS[settings.kit].filter((one) => one === name))[0] ?? SPEAKS[settings.kit][0]!;
/** The light the person chose, which a skin of one light sets aside and gives back. */
let light = settings.theme;

const order = (): void => { if (ready) frame.contentWindow?.postMessage({ aparteCompose: { settings, moment } satisfies Order }, location.origin); };
/** Each kit is an app of its own: another one is another frame, dressed when it says it is there. */
function load(): void {
    const src = `${settings.kit === 'aparte' ? '/preview/skins/' : `/preview/home/${settings.kit}/index.html`}?state=compose`;
    if (frame.getAttribute('src') === src) return;
    ready = false;
    frame.src = src;
}
addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow || event.origin !== location.origin || !event.data?.aparteCompose) return;
    if (event.data.aparteCompose === 'ready') { ready = true; order(); } else paint(event.data.aparteCompose as Worn);
});

/** The form says what the settings are. */
function fill(): void {
    for (const one of all('[data-in]')) one.hidden = !one.dataset['in']!.split(' ').includes(framework);
    for (const field of all<HTMLInputElement>('input[name]')) {
        const value = field.name === 'framework' ? framework : settings[field.name as keyof Settings];
        // A library made for several frameworks has a name in each: the one on the screen is the one chosen.
        if (field.type === 'radio') field.checked = field.value === value && !field.closest<HTMLElement>('[data-in]')?.hidden;
        else if (field.type === 'checkbox') field.checked = value === true;
        else field.value = String(value);
    }
    const ours = settings.kit === 'aparte', only = onlyLight(settings);
    for (const set of all('[data-ours]')) set.hidden = !ours;
    root.querySelector<HTMLElement>('.compose__theirs')!.hidden = ours;
    // A skin of one light has no other: the choice waits for a skin that has both.
    for (const one of all<HTMLInputElement>('input[name="theme"]')) one.disabled = only !== undefined && one.value !== only;
    root.querySelector<HTMLElement>('[data-reply]')!.hidden = settings.messages !== 'reply';
    for (const one of all('[data-start]')) one.setAttribute('aria-pressed', String(isOn(one.dataset['start'] as Start, settings)));
}

/** What the chat wears now: a colour is set for the light on the screen, and a row shows it whoever chose it. */
let wearing: Worn = { light: 'light', colours: {} };
function paint(next: Worn): void {
    wearing = next;
    const { light, colours } = next, set = settings[light];
    for (const row of all('[data-colour]')) {
        const name = row.dataset['colour'] as Colour, field = row.querySelector<HTMLInputElement>('input')!, value = colours[name];
        if (value && document.activeElement !== field) field.value = value;
        row.toggleAttribute('data-none', !value);
        row.querySelector<HTMLButtonElement>('button')!.hidden = !set[name];
    }
    for (const one of all<HTMLButtonElement>('[data-accent]')) one.setAttribute('aria-pressed', String((set.accent ?? '') === one.dataset['accent']));
    root.querySelector('[data-light]')!.textContent = light === 'dark' ? 'These are the colours of the dark side.' : 'These are the colours of the light side.';
    const { ground, raised, hollow, text, quiet, accent, onAccent, question, questionText } = colours;
    const pairs: [string, string | undefined, string, string | undefined][] = [
        ['The text', text, 'the background', ground], ['The text', text, 'the cards', raised], ['The text', text, 'the fills', hollow],
        ['The quieter text', quiet, 'the background', ground], ['The quieter text', quiet, 'the cards', raised],
        ['What is on the accent', onAccent ?? (accent && inkOn(accent)), 'the accent', accent], ['A question', questionText ?? text, 'its colour', question],
    ];
    // Said only for what the person set: the looks answer for theirs.
    const hard = Object.keys(set).length ? pairs.filter(([, ink, , fill]) => ink && fill && contrast(ink, fill) < 4.5) : [];
    const warn = root.querySelector<HTMLElement>('[data-hard]')!;
    warn.hidden = hard.length === 0;
    warn.textContent = hard.slice(0, 2).map(([what, ink, on, fill]) => `${what} is hard to read on ${on}: ${contrast(ink!, fill!).toFixed(1)} to 1, and it takes 4.5.`).join(' ');
}
const setColours = (next: Colours): void => update({ [wearing.light]: next });

let before = new Set<string>();
/** The code, and a mark on the lines the last change wrote. */
function write(): void {
    const now = new Set<string>();
    code.replaceChildren(...files(framework, settings, kits).map((file) => {
        const box = document.createElement('div'), head = document.createElement('div'), name = document.createElement('span'), copy = document.createElement('button'), pre = document.createElement('pre');
        box.className = 'compose__file';
        head.className = 'compose__name';
        name.textContent = file.name;
        copy.type = 'button';
        copy.className = 'aparte-btn aparte-btn--ghost aparte-btn--sm';
        copy.textContent = 'Copy';
        copy.setAttribute('aria-label', `Copy ${file.name}`);
        copy.addEventListener('click', () => {
            void navigator.clipboard.writeText(file.code).then(() => {
                copy.textContent = 'Copied';
                said.textContent = `${file.name} is copied`;
                setTimeout(() => { copy.textContent = 'Copy'; }, 1600);
            });
        });
        for (const line of file.code.split('\n')) {
            const row = document.createElement('span'), id = `${file.name} ${line}`;
            row.textContent = line === '' ? ' ' : line;
            now.add(id);
            if (before.size && !before.has(id)) row.className = 'is-new';
            pre.append(row);
        }
        pre.tabIndex = 0;
        pre.setAttribute('aria-label', file.name);
        head.append(name, copy);
        box.append(head, pre);
        return box;
    }));
    before = now;
}

function update(next: Partial<Settings>): void {
    if (next.theme) light = next.theme;
    settings = { ...settings, ...next, theme: light };
    const only = onlyLight(settings);
    if (only) settings.theme = only;
    fill();
    load();
    order();
    write();
    // Said in full where it is not what this page starts with: a reload brings back what was chosen.
    const query = [toQuery(settings), settings.theme === 'light' && START.theme === 'dark' ? 'theme=light' : '', framework === SPEAKS[settings.kit][0] ? '' : `framework=${framework}`].filter(Boolean).join('&');
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

/** Another framework: its libraries, its code, and the examples of the docs follow. One it does not have gives aparté's own back. */
function speak(next: Framework): void {
    framework = next;
    try { localStorage.setItem(KEPT, next); } catch { /* It holds for this page. */ }
    before = new Set();
    update(SPEAKS[settings.kit].includes(next) ? {} : { kit: 'aparte' });
}

form.addEventListener('input', (event) => {
    const field = event.target as HTMLInputElement;
    if (field.dataset['paint'] !== undefined) { setColours({ ...settings[wearing.light], [field.dataset['paint']]: field.value }); return; }
    if (field.name === 'framework') { speak(field.value as Framework); return; }
    update({ [field.name]: field.type === 'checkbox' ? field.checked : field.value });
    if (field.name === 'welcome' || field.name === 'centre') show('empty');
});
for (const button of all('[data-accent]')) button.addEventListener('click', () => {
    const { accent: _was, ...rest } = settings[wearing.light], accent = button.dataset['accent']!;
    setColours(accent ? { ...rest, accent } : rest);
});
for (const button of all('[data-colour] button')) button.addEventListener('click', () => {
    const row = button.closest<HTMLElement>('[data-colour]')!, { [row.dataset['colour'] as Colour]: _was, ...rest } = settings[wearing.light];
    setColours(rest);
    row.querySelector('input')!.focus();
});
root.querySelector('[data-match]')!.addEventListener('click', () => {
    const accent = settings[wearing.light].accent ?? wearing.colours.accent ?? '#7a4d08';
    // Both sides at once: the other one is a press away, and nobody should find it in other colours.
    update({ light: { ...matching(accent, false) }, dark: { ...matching(accent, true) } });
});
root.querySelector('[data-unpaint]')!.addEventListener('click', () => update({ light: {}, dark: {} }));

for (const button of all('[data-start]')) button.addEventListener('click', () => { update({ ...STARTS[button.dataset['start'] as Start].sets }); show('talk'); });

form.addEventListener('reset', (event) => { event.preventDefault(); before = new Set(); update({ ...START }); });
form.addEventListener('submit', (event) => event.preventDefault());

function show(next: Moment): void {
    moment = next;
    for (const button of all('[data-moment-of]')) button.setAttribute('aria-pressed', String(button.dataset['momentOf'] === moment));
    order();
}
for (const button of all('[data-moment-of]')) button.addEventListener('click', () => show(button.dataset['momentOf'] as Moment));

const tabs = all('[role="tab"]');
function view(tab: HTMLElement): void {
    for (const one of tabs) {
        const on = one === tab;
        one.setAttribute('aria-selected', String(on));
        one.tabIndex = on ? 0 : -1;
        document.getElementById(one.getAttribute('aria-controls')!)!.hidden = !on;
    }
    for (const group of all('[data-for]')) group.hidden = group.dataset['for'] !== tab.dataset['view'];
}
for (const tab of tabs) {
    tab.addEventListener('click', () => view(tab));
    tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        const other = tabs[(tabs.indexOf(tab) + 1) % tabs.length]!;
        view(other);
        other.focus();
    });
}

fill();
load();
write();
