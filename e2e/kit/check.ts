/**
 * Plays every role of your kit on the page, and says what is missing. Copy it beside your kit:
 *
 *     import { checkKit } from './kit-check';
 *     console.table(await checkKit(myKit));
 *
 * If your components read something your app provides, a theme for one, give it your chat, to draw them there:
 *
 *     checkKit(myKit, { within: document.querySelector('[data-aparte-chat]') });
 *
 * It presses, types and reads as the chat does, with events made by a script: what only a real keyboard or a screen
 * reader shows is still yours to try. For development: nothing of the chat needs it.
 */
import {
    AparteConfig, attachConfig, mountActions, mountButton, mountChoice, mountDialog, mountField, mountMenu, mountSelect, mountTabs,
    type RoleAsk, type RoleHandle,
} from '@aparte/core';
import type { AparteKit, Role, RoleMount, RoleSlot } from '@aparte/core/kit';

/** One role of the kit: what draws it, and what the chat needs that it does not do. */
export interface Checked { role: Role; drawnBy: 'your component' | 'your classes' | 'the browser'; missing: string }

const PART = 'data-aparte-part';
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
/** The browser drew. Not for ever: in a tab behind another it never does. */
const drawn = (): Promise<unknown> => Promise.race([new Promise(requestAnimationFrame), wait(1000)]);
/**
 * Waits for something to be true, for a second and a half: a library may draw a little later, and leave later still. A busy
 * machine may draw once a second, and what leaves with an animation leaves by its frames: each look waits for one too.
 */
async function until<T>(read: () => T, ms = 1500): Promise<T> {
    for (let i = 0; i < ms / 50; i++) {
        const got = read();
        if (got) return got;
        await Promise.all([wait(50), drawn()]);
    }
    return read();
}
/** The elements that answer `css`, the ones in an open shadow root too: a library of web components draws its controls there. */
function* all(css: string, root: ParentNode = document): Generator<HTMLElement> {
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.matches(css)) yield el;
        if (el.shadowRoot) yield* all(css, el.shadowRoot);
    }
}
/** What is around an element, itself first, through the shadow roots it is in. */
function* around(el: Element | null): Generator<Element> {
    for (let at: Node | null = el; at; at = at.parentNode ?? (at as ShadowRoot).host ?? null) if (at instanceof Element) yield at;
}
const holds = (box: Element, el: Element | null): boolean => [...around(el)].includes(box);
const isIn = (css: string, el: Element | null): boolean => [...around(el)].some((one) => one.matches(css));
const focused = (): Element | null => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
};
/** What an element says to a screen reader: its words, without the ones it hides from one. */
const text = (el: Element | null | undefined): string => {
    const heard = el?.cloneNode(true) as Element | undefined;
    for (const quiet of heard?.querySelectorAll('[aria-hidden="true"]') ?? []) quiet.remove();
    return (heard?.textContent ?? '').replace(/\s+/g, ' ').trim();
};
const byId = (el: Element, attribute: string): string => (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)
    .map((id) => text((el.getRootNode() as Document).getElementById?.(id))).join(' ').trim();
/** The name a screen reader says: near enough for what a kit draws. */
const nameOf = (el: Element | null | undefined): string => {
    if (!el) return '';
    const label = el.id ? (el.getRootNode() as Document).querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    return byId(el, 'aria-labelledby') || el.getAttribute('aria-label') || text(label ?? el.closest('label')) || text(el) || el.getAttribute('title') || '';
};
/** What a mouse does on an element, from the arrival of the pointer to the click. */
function press(el: Element): void {
    const at = el.getBoundingClientRect();
    const where = { bubbles: true, cancelable: true, composed: true, clientX: at.x + at.width / 2, clientY: at.y + at.height / 2, button: 0 };
    const pointer = { ...where, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    for (const type of ['pointerover', 'pointerenter', 'pointermove']) el.dispatchEvent(new PointerEvent(type, pointer));
    el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    if (el.dispatchEvent(new MouseEvent('mousedown', { ...where, buttons: 1, detail: 1 }))) (el.closest('button, input, a[href], [tabindex]') as HTMLElement | null)?.focus();
    el.dispatchEvent(new PointerEvent('pointerup', pointer));
    el.dispatchEvent(new MouseEvent('mouseup', { ...where, detail: 1 }));
    el.dispatchEvent(new MouseEvent('click', { ...where, detail: 1 }));
}
/** Presses a key on `el`; whether an app around the chat would act on it too. */
function key(name: 'Enter' | 'Escape' | 'ArrowRight', el: Element): boolean {
    let free = false;
    const hear = (event: Event): void => { free = !event.defaultPrevented; };
    addEventListener('keydown', hear);
    // Some libraries still read the number of a key.
    const press = { key: name, code: name, keyCode: { Enter: 13, Escape: 27, ArrowRight: 39 }[name], bubbles: true, cancelable: true, composed: true };
    el.dispatchEvent(new KeyboardEvent('keydown', press));
    el.dispatchEvent(new KeyboardEvent('keyup', press));
    removeEventListener('keydown', hear);
    return free;
}
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    // The setter of the element itself: React watches the one it put on the input.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, 'value')!.set!.call(el, value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value, inputType: 'insertText' }));
}

type Told = Record<string, unknown[][]>;
interface Desk {
    /** Asks for the role, as the chat does. */
    ask(more: Record<string, unknown>): void;
    /** What the kit called, and with what. */
    told: Told;
    /** The element that wears `data-aparte-part`, or what is inside it when the attribute is on a box around. */
    part(name: string): HTMLElement | null;
    /** What floats, wherever the kit put it. */
    find(css: string): HTMLElement | null;
    layered(el: Element | null): boolean;
    must(cond: unknown, otherwise: string): void;
}

const MOUNT = {
    button: mountButton, actions: mountActions, menu: mountMenu, dialog: mountDialog, field: mountField, choice: mountChoice, select: mountSelect, tabs: mountTabs,
} as unknown as Record<Role, (box: HTMLElement, ask: object, options: { owner: Element }) => RoleHandle<Role> & { update(ask: object): void }>;
const CALLS = ['onAct', 'onOpenChange', 'onClosed', 'onValue', 'onEnter', 'onEscape', 'onLeave', 'onGroupOpen'];
const CONTROL = 'button, input:not([type=hidden]), textarea, select, [role=button], [role=radio], [role=checkbox], [role=combobox], [role=tab], [role=menuitem], [role=menuitemcheckbox]';

const PLAY: { [R in Role]: (desk: Desk) => Promise<void> } = {
    async button({ ask, told, part, must }) {
        ask({ label: 'Continue', description: 'resumes the reply', keys: '1' } satisfies Partial<RoleAsk<HTMLElement>['button']>);
        const el = await until(() => part('root'));
        must(el, `put ${PART}="root" on the button`);
        if (!el) return;
        must(nameOf(el).startsWith('Continue'), 'write `label`: it is the name of the button');
        must(!/resumes|\b1\b/.test(nameOf(el)), 'keep `description` and `keys` out of the name: aria-describedby, aria-keyshortcuts');
        must(/resumes/.test(byId(el, 'aria-describedby') + (el.getAttribute('aria-description') ?? '')), 'say `description` (aria-describedby)');
        must(el.getAttribute('aria-keyshortcuts') === '1', 'say `keys` (aria-keyshortcuts)');
        press(el);
        must(told['onAct']?.length === 1, `call \`onAct\` once for a click (${told['onAct']?.length ?? 0} times)`);
        ask({ label: 'Stop', icon: 'stop', iconOnly: true, pressed: true });
        must(await until(() => nameOf(part('root')) === 'Stop'), 'draw again when `update` comes, with `label` as the name of an icon alone (aria-label)');
        must(await until(() => part('root')?.getAttribute('aria-pressed') === 'true'), 'say `pressed` (aria-pressed)');
        ask({ label: 'Stop', disabled: true });
        must(await until(() => { const now = part('root'); return now?.matches(':disabled') || now?.getAttribute('aria-disabled') === 'true'; }), 'say `disabled`');
    },
    async actions({ ask, told, part, find, must }) {
        const items = [{ id: 'copy', label: 'Copy', icon: 'copy' }, { id: 'retry', label: 'Retry', icon: 'retry' }, { id: 'up', label: 'Good answer', icon: 'thumbUp', pressed: true }];
        ask({ label: 'Message actions', items });
        const first = await until(() => part('copy'));
        must(first && part('retry'), `put ${PART} on each button, with the \`id\` of its action`);
        must(nameOf(find('[role=toolbar]')) === 'Message actions', 'make the row a toolbar named by `label` (role="toolbar", aria-label)');
        if (!first || !part('retry')) return;
        must(nameOf(first) === 'Copy', 'name a button that is an icon alone (aria-label)');
        const row = find('[role=toolbar]'), stops = items.filter(({ id }) => part(id)!.tabIndex >= 0).length;
        // Some libraries put it on the row itself, until somebody is in it.
        must(stops === 1 || (!stops && row && row.tabIndex >= 0), 'one tab stop for the whole row (tabindex)');
        first.focus();
        key('ArrowRight', first);
        must(await until(() => holds(part('retry')!, focused())), 'go from a button to the next with the arrows');
        press(part('retry')!);
        must(told['onAct']?.length === 1 && told['onAct'][0]![0] === 'retry', 'call `onAct(id)` once for a click');
        ask({ label: 'Message actions', items: items.slice(0, 1) });
        must(await until(() => !part('retry')), 'take away an action that is no longer in `items`');
    },
    async menu({ ask, told, part, find, layered, must }) {
        const entries = [{ id: 'rename', label: 'Rename', icon: 'edit' }, { id: 'pin', label: 'Pin', checked: true }, { id: 'delete', label: 'Delete', tone: 'danger' }];
        ask({ label: 'Conversation', trigger: { label: 'Open', icon: 'more' }, entries });
        const trigger = await until(() => part('trigger'));
        must(trigger, `put ${PART}="trigger" on the button`);
        if (!trigger) return;
        press(trigger);
        must(await until(() => told['onOpenChange']?.[0]?.[0] === true), 'call `onOpenChange(true, \'trigger\')` when the button is pressed');
        const menu = await until(() => find('[role=menu]'));
        must(menu, 'open a menu (role="menu") when `open` says so');
        if (!menu) return;
        must(layered(menu), 'open it in `slot.layer`: under the chat it is cut, and a letter typed in it goes to the message box');
        const entry = await until(() => part('rename'));
        must(entry, `put ${PART} on each entry, with its \`id\``);
        must(await until(() => holds(menu, focused())), 'take the focus when it opens');
        must(part('pin')?.getAttribute('aria-checked') === 'true', 'say `checked` (role="menuitemcheckbox", aria-checked)');
        const free = key('Escape', holds(menu, focused()) ? focused()! : menu);
        must(await until(() => told['onOpenChange']!.some(([open]) => open === false)), 'close on Escape: `onOpenChange(false, \'escape\')`');
        must(!free, 'stop that Escape (preventDefault and stopPropagation): a dialog of your app around the chat would close too');
        must(await until(() => told['onClosed']?.length, 5000), 'call `onClosed` once the menu has left the page');
        must(await until(() => !find('[role=menu]')), 'take the menu off the page');
        press(part('trigger')!);
        const again = await until(() => part('delete'));
        if (again) press(again);
        must(await until(() => told['onAct']?.length === 1 && told['onAct'][0]![0] === 'delete'), 'call `onAct(id)` once for a click on an entry');
        await until(() => !find('[role=menu]'));
        ask({ label: 'Conversation', trigger: null, at: { x: 60, y: 60 }, entries, open: true });
        must(await until(() => nameOf(find('[role=menu]')) === 'Conversation'), 'name a menu that opens at a point by `label` (aria-label)');
        ask({ label: 'Conversation', trigger: null, at: { x: 60, y: 60 }, entries, open: false });
        await until(() => !find('[role=menu]'));
    },
    async dialog({ ask, told, part, find, layered, must }) {
        const question = { kind: 'alert', title: 'Delete it?', description: 'It is gone for good.', closeLabel: 'Close', actions: [{ id: 'no', label: 'Cancel', safe: true }, { id: 'yes', label: 'Delete', tone: 'danger', emphasis: 'solid' }] };
        ask({ ...question, open: true });
        const box = await until(() => find('[role=alertdialog]'));
        must(box, 'draw a question (`kind: \'alert\'`) as role="alertdialog"');
        if (box) {
            must(nameOf(box) === 'Delete it?', 'name it by `title` (aria-labelledby)');
            must(layered(box), 'open it in `slot.layer`');
            must(part('no') && part('yes'), `put ${PART} on each answer, with its \`id\``);
            must(await until(() => part('no') && holds(part('no')!, focused())), 'put the focus of a question on the answer marked `safe`');
            must(!part('close'), 'no close button on a question: it is answered');
            // The veil is what the far corner of the window shows. A press made by a script moves no focus: what a browser does of
            // it is done here, unless the kit has cancelled one of the two events that begin it.
            const veil = document.elementFromPoint(innerWidth - 2, innerHeight - 2), began = { bubbles: true, cancelable: true, composed: true };
            if (veil && !holds(box, veil) && veil.dispatchEvent(new PointerEvent('pointerdown', began)) && veil.dispatchEvent(new MouseEvent('mousedown', began))) {
                const next = veil.closest<HTMLElement>('button, input, a[href], [tabindex]');
                if (next) next.focus(); else (focused() as HTMLElement | null)?.blur();
            }
            veil?.dispatchEvent(new MouseEvent('click', began));
            must(await until(() => holds(box, focused())), 'keep the focus in it when what is around a question is pressed: its veil cancels `mousedown`');
            if (part('yes')) press(part('yes')!);
            must(await until(() => told['onAct']?.length === 1 && told['onAct'][0]![0] === 'yes'), 'call `onAct(id)` once for a click on an answer');
        }
        ask({ ...question, open: false });
        must(await until(() => told['onClosed']?.length, 5000), 'call `onClosed` once the dialog has left the page');
        const content = document.createElement('p');
        content.textContent = 'What the chat put inside';
        ask({ title: 'Settings', closeLabel: 'Close this window', open: true, content });
        const plain = await until(() => find('[role=dialog]'));
        must(plain, 'draw the other kind as role="dialog"');
        if (plain) {
            must(await until(() => holds(plain, content)), 'put `content` in it');
            must(await until(() => nameOf(part('close')) === 'Close this window'), `give it a close button named by \`closeLabel\`, with ${PART}="close"`);
            const before = told['onOpenChange']?.length ?? 0;
            key('Escape', holds(plain, focused()) ? focused()! : plain);
            must(await until(() => (told['onOpenChange']?.length ?? 0) > before), 'close on Escape: `onOpenChange(false, \'escape\')`');
        }
        ask({ title: 'Settings', closeLabel: 'Close this window', open: false, content });
        await until(() => !find('[role=dialog]'));
    },
    async field({ ask, told, part, must }) {
        ask({ label: 'Title', value: 'Plan', help: 'Short is better' });
        const el = await until(() => part('input')) as HTMLInputElement | null;
        must(el && 'value' in el, `put ${PART}="input" on the input itself, or on a box around it`);
        if (!el || !('value' in el)) return;
        must(nameOf(el) === 'Title', 'name it by `label` (a <label for>, or aria-label with `hideLabel`)');
        must(el.value === 'Plan', 'show `value`');
        must(/Short/.test(byId(el, 'aria-describedby')), 'tie `help` to it (aria-describedby)');
        el.focus();
        type(el, 'Plans');
        must(await until(() => told['onValue']?.at(-1)?.[0] === 'Plans'), 'call `onValue(text)` as one types');
        key('Enter', el);
        must(told['onEnter']?.length === 1, 'call `onEnter` on Enter');
        el.blur();
        must(await until(() => told['onLeave']?.length), 'call `onLeave` when the focus leaves');
        ask({ label: 'Title', value: 'Plan', error: 'Already taken' });
        must(await until(() => part('input')?.getAttribute('aria-invalid') === 'true'), 'say `error` (aria-invalid)');
        must(await until(() => /taken/.test(byId(part('input')!, 'aria-describedby') + byId(part('input')!, 'aria-errormessage'))), 'tie the words of `error` to it (aria-describedby)');
    },
    async choice({ ask, told, part, find, must }) {
        const options = [{ value: 'pdf', label: 'PDF', badge: 'Recommended', description: 'To print it' }, { value: 'md', label: 'Markdown', keys: '2' }];
        ask({ label: 'Which format?', value: ['pdf'], options });
        const one = await until(() => part('md'));
        must(one && part('pdf'), `put ${PART} on each choice, with its \`value\``);
        if (!one || !part('pdf')) return;
        const on = (el: HTMLElement | null): boolean => !!el && ((el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true');
        must(one.matches('[type=radio], [role=radio]'), 'one answer: draw radio buttons');
        must(nameOf(find('[role=radiogroup], fieldset, [role=group]')) === 'Which format?' || /Which format/.test(text(find('legend'))), 'name the group by `label`');
        must(/PDF.*Recommended/.test(nameOf(part('pdf'))), 'write `badge` in the name of the choice');
        must(on(part('pdf')) && !on(one), 'tick what `value` says');
        press(one);
        must(await until(() => (told['onValue']?.at(-1)?.[0] as string[] | undefined)?.join() === 'md'), 'call `onValue([value])` for a click');
        ask({ label: 'Which format?', value: ['md'], options });
        await until(() => on(part('md')));
        const second = [...all('*')].filter((el) => text(el) === 'To print it').at(-1);
        must(second, 'show the `description` of a choice');
        if (second) press(second);
        must(!second || await until(() => (told['onValue']?.at(-1)?.[0] as string[] | undefined)?.join() === 'pdf'), 'take a choice by its second line too: put its `description` inside its `<label>`');
        ask({ label: 'Which formats?', value: ['pdf'], options, multiple: true });
        const several = await until(() => (part('md')?.matches('[type=checkbox], [role=checkbox]') ? part('md') : null));
        must(several, '`multiple`: draw boxes to tick');
        if (several) press(several);
        must(!several || await until(() => (told['onValue']?.at(-1)?.[0] as string[] | undefined)?.length === 2), 'with `multiple`, call `onValue` with every value that is ticked');
    },
    async select({ ask, told, part, find, must }) {
        const groups = [{ id: 'g', label: 'Fast', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }] }];
        ask({ label: 'Model', value: 'a', groups, search: { placeholder: 'Find a model', empty: 'Nothing found' } });
        const trigger = await until(() => part('trigger'));
        must(trigger, `put ${PART}="trigger" on what opens the list`);
        if (!trigger || trigger instanceof HTMLSelectElement) return;
        must(/Model/.test(nameOf(trigger)), 'name it by `label` (aria-label)');
        // A button says it, a field holds it, and some write it beside the field.
        const shown = (): string => [text(trigger), (trigger as HTMLInputElement).value ?? '', text(trigger.closest(`[${PART}]`))].join(' ');
        must(await until(() => /Alpha/.test(shown())), 'show the option `value` says');
        const field = trigger.matches(CONTROL) ? trigger : trigger.querySelector<HTMLElement>(CONTROL) ?? trigger;
        const said = [field.getAttribute('role') === 'combobox' ? text(field) : nameOf(field), (field as HTMLInputElement).value, byId(field, 'aria-describedby'), field.getAttribute('aria-description')];
        must(/Alpha/.test(said.join(' ')), 'say the option to a screen reader too: the value or the words of what takes the focus, or its aria-describedby');
        press(trigger);
        must(await until(() => told['onOpenChange']?.at(-1)?.[0] === true), 'say it opens: `onOpenChange(true)`');
        const list = await until(() => find('[role=listbox]'), 5000); // told to open, it may be drawn late on a slow page
        must(list, 'open a list (role="listbox")');
        // The field that shows the choice may be the one to type in.
        const search = await until(() => find('input[placeholder="Find a model"]') ?? (trigger.matches('input[aria-autocomplete]') ? trigger : null));
        must(search, 'offer the `search`, with its `placeholder`');
        must(!search || await until(() => holds(search, focused())), 'put the focus on the search when the list opens');
        const bravo = await until(() => [...all('[role=option]')].find((el) => /Bravo/.test(text(el))) ?? null);
        if (bravo) press(bravo);
        must(await until(() => told['onValue']?.at(-1)?.[0] === 'b'), 'call `onValue(value)` for a click on an option');
        must(await until(() => told['onOpenChange']?.at(-1)?.[0] === false), 'close after a choice: `onOpenChange(false)`');
        await until(() => !find('[role=listbox]'));
    },
    async tabs({ ask, told, part, must }) {
        ask({ label: 'Questions', value: 'one', doneLabel: 'Answered', items: [{ id: 'one', label: 'City', tabId: 'kit-check-t1', panelId: 'kit-check-p1', done: true }, { id: 'two', label: 'Days', tabId: 'kit-check-t2', panelId: 'kit-check-p2' }] });
        const [one, two] = [await until(() => part('one')), part('two')];
        must(one && two, `put ${PART} on each tab, with its \`id\``);
        if (!one || !two) return;
        must(one.getAttribute('role') === 'tab' && isIn('[role=tablist]', one), 'draw tabs in a tablist (role="tab", role="tablist")');
        must(one.getAttribute('aria-selected') === 'true', 'say which one is chosen (aria-selected)');
        must(one.id === 'kit-check-t1' && one.getAttribute('aria-controls') === 'kit-check-p1', 'write `tabId` as its id and `panelId` as its aria-controls');
        must(/Answered/.test(nameOf(one)), 'read `doneLabel` with a tab that is `done`');
        press(two);
        must(await until(() => told['onValue']?.at(-1)?.[0] === 'two'), 'call `onValue(id)` for a click');
    },
};

/** What each role of `kit` does not do yet; an empty `missing` is a role that is whole. */
export async function checkKit(kit: AparteKit, { within = document.body }: { within?: Element | null } = {}): Promise<Checked[]> {
    const rows: Checked[] = [];
    for (const role of Object.keys(PLAY) as Role[]) {
        const how = kit.roles[role];
        if (typeof how !== 'function') {
            rows.push({ role, drawnBy: how ? 'your classes' : 'the browser', missing: '' });
            continue;
        }
        const missing: string[] = [];
        const told: Told = {};
        let ready = 0, fell = '';
        /** What the kit calls, noted before the chat hears it: the chat makes up for some of what is missing. */
        const noted = <P extends object>(props: P): P => ({ ...props, ...Object.fromEntries(Object.entries(props).filter(([, value]) => typeof value === 'function')
            .map(([name, call]) => [name, (...args: unknown[]) => { (told[name] ??= []).push(args); (call as (...all: unknown[]) => void)(...args); }])) });
        const seen: RoleMount<Role> = (box, props, slot) => {
            try {
                const view = (how as RoleMount<Role>)(box, noted(props), Object.create(slot, {
                    ready: { value: () => { ready++; slot.ready(); } },
                    failed: { value: (error: unknown) => { fell = String(error); slot.failed(error); } },
                }) as RoleSlot);
                return { update: (next) => view.update(noted(next)), destroy: () => view.destroy() };
            } catch (error) { fell = String(error); throw error; }
        };
        // A chat of its own, in a corner of the window: a component is drawn once it is near the screen.
        const stage = (within ?? document.body).appendChild(document.createElement('div'));
        stage.setAttribute('data-aparte-chat', '');
        stage.style.cssText = 'position: fixed; inset: 8px auto auto 8px; inline-size: 420px; z-index: 2147483000';
        const config = new AparteConfig();
        config.setKit({ ...kit, roles: { [role]: seen } });
        attachConfig(stage, config);
        const box = stage.appendChild(document.createElement('div'));
        let handle: ReturnType<(typeof MOUNT)[Role]> | null = null;
        const desk: Desk = {
            told,
            ask(more) {
                const whole = { ...Object.fromEntries(CALLS.map((name) => [name, () => undefined])), ...more };
                if (handle) handle.update(whole); else handle = MOUNT[role](box, whole, { owner: box });
            },
            part(name) {
                const el = [...all(`[${PART}="${CSS.escape(name)}"]`)].find((one) => holds(stage, one)) ?? null;
                return !el || el.matches(CONTROL) ? el : [...(el.shadowRoot ? all(CONTROL, el.shadowRoot) : []), ...all(CONTROL, el)][0] ?? el;
            },
            find: (css) => [...all(css)].find((el) => el.checkVisibility() && (holds(stage, el) || !isIn('[data-aparte-chat]', el))) ?? null,
            layered: (el) => isIn('[data-aparte-layer]', el),
            must(cond, otherwise) { if (!cond) missing.push(otherwise); },
        };
        try { await PLAY[role](desk); } catch (error) { missing.push(`the check stopped: ${String(error)}`); }
        if (fell) missing.unshift(`it threw, and the browser's element took its place: ${fell}`);
        else if (!ready) missing.unshift('call `slot.ready()` after each drawing');
        (handle as RoleHandle<Role> | null)?.destroy();
        await wait(50);
        if (box.childElementCount) missing.push('leave nothing behind when it is taken away (`destroy`)');
        stage.remove();
        rows.push({ role, drawnBy: 'your component', missing: missing.join(' · ') });
    }
    return rows;
}
