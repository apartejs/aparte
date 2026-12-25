/** `/compose/`: the form, the frame it dresses, and the code it writes. */
import { LOOKS } from '../home/looks';
import { files, SPEAKS, type Framework, type Kits } from './code';
import { DEFAULTS, fromQuery, toQuery, type Settings } from './settings';
import type { Moment, Order } from './stage';

const root = document.querySelector<HTMLElement>('[data-compose]')!;
const form = root.querySelector<HTMLFormElement>('form')!, frame = root.querySelector<HTMLIFrameElement>('iframe')!;
const code = root.querySelector<HTMLElement>('.compose__code')!, said = root.querySelector<HTMLElement>('[data-said]')!;
const kits = JSON.parse(root.dataset['kits']!) as Kits;
const all = <E extends HTMLElement = HTMLElement>(css: string): E[] => [...root.querySelectorAll<E>(css)];

let settings: Settings = fromQuery(location.search, LOOKS.map(({ id }) => id));
let moment: Moment = 'talk', framework: Framework = 'React', ready = false;
/** The light the person chose, which a skin of one light sets aside and gives back. */
let light = settings.theme;

const FRAME = { aparte: '/preview/skins/', shadcn: '/preview/home/shadcn/index.html', material: '/preview/home/material/index.html' } as const;
const order = (): void => { if (ready) frame.contentWindow?.postMessage({ aparteCompose: { settings, moment } satisfies Order }, location.origin); };
/** Each kit is an app of its own: another one is another frame, dressed when it says it is there. */
function load(): void {
    const src = `${FRAME[settings.kit]}?state=compose`;
    if (frame.getAttribute('src') === src) return;
    ready = false;
    frame.src = src;
}
addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow || event.origin !== location.origin || event.data?.aparteCompose !== 'ready') return;
    ready = true;
    order();
});

/** The form says what the settings are. */
function fill(): void {
    for (const field of all<HTMLInputElement>('input[name]')) {
        const value = settings[field.name as keyof Settings];
        if (field.type === 'radio') field.checked = field.value === value;
        else if (field.type === 'checkbox') field.checked = value === true;
        else if (field.name === 'own') { if (settings.accent) field.value = settings.accent; } else field.value = String(value);
    }
    const ours = settings.kit === 'aparte', only = LOOKS.find(({ id }) => id === settings.skin)?.only;
    for (const set of all('[data-ours]')) set.hidden = !ours;
    root.querySelector<HTMLElement>('.compose__theirs')!.hidden = ours;
    // A skin of one light has no other: the choice waits for a skin that has both.
    for (const one of all<HTMLInputElement>('input[name="theme"]')) one.disabled = ours && only !== undefined && one.value !== only;
    const speaks = SPEAKS[settings.kit];
    if (!speaks.includes(framework)) framework = speaks[0]!;
    for (const one of all('[data-framework]')) {
        one.hidden = !speaks.includes(one.dataset['framework'] as Framework);
        one.setAttribute('aria-pressed', String(one.dataset['framework'] === framework));
    }
}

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
    const only = settings.kit === 'aparte' ? LOOKS.find(({ id }) => id === settings.skin)?.only : undefined;
    if (only) settings.theme = only;
    fill();
    load();
    order();
    write();
    const query = toQuery(settings);
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

form.addEventListener('input', (event) => {
    const field = event.target as HTMLInputElement;
    if (field.name === 'own') update({ accent: field.value });
    else if (field.name === 'skin') update({ skin: field.value, accent: '' });
    else update({ [field.name]: field.type === 'checkbox' ? field.checked : field.value });
    if (field.name === 'welcome' || field.name === 'centre') show('empty');
});
form.addEventListener('reset', (event) => { event.preventDefault(); before = new Set(); update({ ...DEFAULTS }); });
form.addEventListener('submit', (event) => event.preventDefault());

function show(next: Moment): void {
    moment = next;
    for (const button of all('[data-moment-of]')) button.setAttribute('aria-pressed', String(button.dataset['momentOf'] === moment));
    order();
}
for (const button of all('[data-moment-of]')) button.addEventListener('click', () => show(button.dataset['momentOf'] as Moment));
for (const button of all('[data-framework]')) button.addEventListener('click', () => {
    framework = button.dataset['framework'] as Framework;
    for (const one of all('[data-framework]')) one.setAttribute('aria-pressed', String(one === button));
    before = new Set();
    write();
});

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
