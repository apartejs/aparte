/**
 * What moves on the home page: the apps of its first screen, the pieces and the line of code each part lights, the
 * looks, and on a phone the two rows that show one kit at a time. The components themselves come with moments.ts, once
 * the reader nears the first of them: the page reads and shows its first screen without them.
 */
import type { Moment } from './moments';
import { LOOKS } from './looks';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(max-width: 760px)');
const root = document.documentElement;
const theme = (): string => root.dataset['theme'] ?? 'light';
const all = <E extends HTMLElement = HTMLElement>(selector: string, within: ParentNode = document): E[] => [...within.querySelectorAll<E>(selector)];

// ── One chat, an app for each library, three at a time ────────────────────────────────────────────────────────────────────

const trio = document.querySelector<HTMLElement>('.trio')!;
const worlds = all('.world', trio), picks = all<HTMLButtonElement>('[data-pick]');
let step = calm ? 'approval' : 'empty', live: HTMLIFrameElement | undefined, fits: ResizeObserver | undefined, touched = false, toured = false;

const show = (): void => { for (const shot of all('.shot', trio)) shot.classList.toggle('is-on', shot.dataset['step'] === step); };
show();

/** The chat of this kit lives, at the moment the three have reached; the one that lived is a picture again. */
function wake(world: HTMLElement, state: 'play' | 'approval'): void {
    const screen = world.querySelector<HTMLElement>('.world__screen')!;
    live?.remove();
    fits?.disconnect();
    for (const one of worlds) {
        one.classList.toggle('is-live', one === world);
        one.classList.toggle('held', one === world);
        one.querySelector('.world__live')!.textContent = one === world ? 'Live' : 'Try it live';
    }
    const frame = document.createElement('iframe');
    frame.title = `The chat drawn with ${world.querySelector('b')?.textContent ?? ''}, live`;
    // aparté's is a page of the site; the others are the example apps, copied beside it (scripts/build-home-kits.mjs).
    const kit = world.dataset['kit'];
    frame.src = `/preview/home/${kit}/${kit === 'aparte' ? '' : 'index.html'}?${new URLSearchParams({ theme: theme(), ...(state === 'approval' ? { state } : {}) })}`;
    fits = new ResizeObserver(() => { frame.style.transform = `scale(${screen.clientWidth / 416})`; });
    fits.observe(screen);
    screen.append(frame);
    live = frame;
}
const middle = worlds.findIndex((world) => world.dataset['kit'] === 'aparte');
wake(worlds[middle]!, calm ? 'approval' : 'play');

/** On a computer the one that lives is in the middle, between the two beside it on the shelf, which goes round. */
const place = (i: number): void => worlds.forEach((world, at) => {
    const from = (at - i + worlds.length) % worlds.length, where = from === 0 ? 'middle' : from === 1 ? 'after' : from === worlds.length - 1 ? 'before' : undefined;
    if (where) { world.dataset['at'] = where; world.classList.add('is-near'); } else delete world.dataset['at'];
});
function choose(i: number): void {
    const world = worlds[i]!;
    touched = true;
    if (phone.matches) slideTo(i);
    if (world.classList.contains('is-live')) return;
    const go = (): void => {
        place(i);
        wake(world, step === 'approval' || step === 'done' ? 'approval' : 'play');
        mark();
    };
    if (calm || phone.matches || !document.startViewTransition) go();
    else document.startViewTransition(go);
}
worlds.forEach((world, i) => { for (const part of ['.world__live', '.world__window']) world.querySelector(part)!.addEventListener('click', () => choose(i)); });

/** A row of names that is wider than the screen keeps the chosen one on it. */
const keep = (name: HTMLElement): void => { const row = name.parentElement!; row.scrollLeft = name.offsetLeft - row.offsetLeft - (row.clientWidth - name.offsetWidth) / 2; };

// On a phone one app shows at a time, and the row above says which. The pictures of the others wait until they are close.
const slideTo = (i: number, smooth = true): void => {
    const world = worlds[i]!;
    trio.scrollTo({ left: world.offsetLeft - trio.offsetLeft - (trio.clientWidth - world.offsetWidth) / 2, behavior: smooth && !calm ? 'smooth' : 'instant' });
};
let marked = middle;
function mark(): void {
    const centre = trio.scrollLeft + trio.clientWidth / 2;
    const away = worlds.map((world) => Math.abs(world.offsetLeft - trio.offsetLeft + world.offsetWidth / 2 - centre));
    const on = phone.matches ? away.indexOf(Math.min(...away)) : worlds.findIndex((world) => world.classList.contains('is-live'));
    if (on === marked) return;
    marked = on;
    picks.forEach((pick, i) => { pick.classList.toggle('is-on', i === on); if (i === on) pick.setAttribute('aria-current', 'true'); else pick.removeAttribute('aria-current'); });
    keep(picks[on]!);
}
const settle = (): void => { if (phone.matches && !touched) slideTo(middle, false); mark(); keep(picks[marked]!); };
settle();
phone.addEventListener('change', settle);
trio.addEventListener('scroll', mark, { passive: true });
for (const gesture of ['pointerdown', 'wheel', 'keydown']) trio.addEventListener(gesture, () => { touched = true; }, { passive: true });
picks.forEach((pick, i) => pick.addEventListener('click', () => choose(i)));
const close = new IntersectionObserver((entries) => { for (const { isIntersecting, target } of entries) if (isIntersecting) { target.classList.add('is-near'); close.unobserve(target); } }, { root: trio, rootMargin: '0px 60%' });
for (const world of worlds) close.observe(world);

addEventListener('message', (event) => {
    if (!live || event.source !== live.contentWindow || typeof event.data?.aparteHome !== 'string') return;
    const next = ({ ready: 'empty', weather: 'weather', approval: 'approval', done: 'done' } as Record<string, string>)[event.data.aparteHome];
    // A second app starts from the approval the first one had reached: its own first moments are not a way back.
    if (!next || (next !== 'done' && step === 'approval')) return;
    step = next;
    show();
    if (next === 'approval' && phone.matches && !toured && !calm) {
        toured = true;
        for (const [ms, i] of [[1600, middle - 1], [4200, middle + 1], [6800, middle]] as const) setTimeout(() => { if (!touched) slideTo(i); }, ms);
    }
});

// ── The pieces ──────────────────────────────────────────────────────────────────────────────

const hosts = all('[data-moment], [data-live]');
const wear = document.querySelector<HTMLElement>('[data-wear]')!;
let looks: Moment | undefined;

async function draw(): Promise<void> {
    const { mount } = await import('./moments');
    for (const host of hosts) {
        const name = host.dataset['live'] ?? host.dataset['moment']!;
        const lines = all('.bit__line[data-part]', host.closest('.bit') ?? host);
        const piece = mount(name, host, {
            live: host.dataset['live'] !== undefined,
            aim: (target) => { if (target) for (const line of lines) line.classList.toggle('is-on', target.matches(line.dataset['part']!) || !!target.closest(line.dataset['part']!)); },
        });
        if (name === 'skins') looks = piece;
        await piece.still();
        if (!calm) new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) piece.play(); else piece.pause(); }, { threshold: 0.3 }).observe(host);
    }
}
const near = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    near.disconnect();
    void draw();
}, { rootMargin: '1200px 0px' });
for (const host of hosts) near.observe(host);

/** A component leans towards the pointer that comes near it. */
if (!calm && matchMedia('(hover: hover)').matches) for (const bit of all('.bit')) {
    const piece = bit.querySelector<HTMLElement>('.bit__piece')!;
    const lean = (x: number, y: number): void => { piece.style.setProperty('--lean-x', `${x}px`); piece.style.setProperty('--lean-y', `${y}px`); };
    bit.addEventListener('pointermove', (event) => {
        const box = bit.getBoundingClientRect();
        lean(((event.clientX - box.left) / box.width - 0.5) * 16, ((event.clientY - box.top) / box.height - 0.5) * 12);
    });
    bit.addEventListener('pointerleave', () => lean(0, 0));
}

// ── The looks ───────────────────────────────────────────────────────────────────────────────

const buttons = all<HTMLButtonElement>('[data-look]', wear), says = wear.querySelector<HTMLElement>('[data-wear-code]')!;
wear.addEventListener('home-skin', (event) => {
    const { id, ground, ink } = (event as CustomEvent<(typeof LOOKS)[number]>).detail;
    wear.style.setProperty('--wear', ground);
    wear.style.setProperty('--wear-ink', ink);
    says.textContent = id ? ` data-aparte-skin="${id}"` : '';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset['look'] === id));
});
for (const button of buttons) button.addEventListener('click', () => looks?.wear?.(LOOKS.find((look) => look.id === button.dataset['look'])!));

// ── What a kit redraws, one kit at a time ────────────────────────────────────────

const sheet = document.querySelector<HTMLElement>('.sheet')!, tabs = all<HTMLButtonElement>('[data-sheet]', sheet), link = document.querySelector<HTMLAnchorElement>('[data-sheet-link]')!;
for (const tab of tabs) tab.addEventListener('click', () => {
    const kit = tab.dataset['sheet']!;
    for (const one of tabs) one.setAttribute('aria-pressed', String(one === tab));
    for (const chip of all('.chip', sheet)) chip.hidden = chip.dataset['kit'] !== kit;
    link.href = `/compose/${kit === 'aparte' ? '' : `?kit=${kit}`}`;
    link.querySelector('span')!.textContent = tab.textContent;
});

// ── The theme, changed on the page ──────────────────────────────────────────────────────────

new MutationObserver(() => live?.contentWindow?.postMessage({ aparteTheme: theme() }, location.origin)).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
