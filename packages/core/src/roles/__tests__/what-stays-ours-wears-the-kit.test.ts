// @vitest-environment jsdom
/**
 * A few buttons stay core's own to draw: HTML in the middle of a text, a name that is not the
 * word shown, an app's own mark. Each wears what the buttons around it wear, whatever the kit,
 * and follows one set later without losing the focus or the "Copied" a person is looking at.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AparteConfig, aparteGlobalConfig, attachConfig } from '../../config/index.js';
import { registerDefaultRenderers } from '../../renderers/segment-renderers.js';
import { setupQuoteSelection } from '../../components/viewport/quote-selection.js';
import type { AparteCompactor, AparteMessage, AparteSegment } from '../../types/index.js';
import { aparteKit } from '../../../../plugins/kit/src/kit.js';
import { roleClass, type AparteKit } from '../index.js';
import { component, kit as library, turn } from './fake-kit.js';

/** jsdom has neither. */
URL.createObjectURL ??= () => 'blob:vitest';
URL.revokeObjectURL ??= () => undefined;
globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;

const OURS = /(^|\s)aparte-btn/;
/** A library whose buttons are components, and which gives no class. */
const mounted = { button: component('button') } as AparteKit['roles'];
const components = (): AparteKit => library({ name: 'components', roles: mounted });
/** The same, with the classes of what stays ours. */
const withClasses = (): AparteKit => library({
    name: 'with classes', roles: mounted,
    classes: { button: { root: (p) => `lib lib-${p.emphasis}${p.tone === 'neutral' ? '' : ` lib-${p.tone}`} lib-${p.size}${p.iconOnly && p.icon ? ' lib-square' : ''}` } },
});

let chat: HTMLElement;
/** What a test started and must stop. */
const undo: (() => void)[] = [];
beforeEach(() => {
    registerDefaultRenderers();
    document.body.innerHTML = '<div data-aparte-chat id="chat"></div>';
    chat = document.body.firstElementChild as HTMLElement;
});
afterEach(() => {
    for (const stop of undo.splice(0)) stop();
    document.getSelection()?.removeAllRanges();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit);
});

function reply(...segments: Record<string, unknown>[]): HTMLElement {
    const bubble = document.createElement('aparte-chat-bubble') as HTMLElement & { setSegments(s: AparteSegment[]): void };
    bubble.setAttribute('message-id', 'a1');
    bubble.setAttribute('data-role', 'assistant');
    chat.append(bubble);
    bubble.setSegments(segments.map((s, index) => ({ id: `s${index}`, messageId: 'a1', index, ...s })) as unknown as AparteSegment[]);
    return bubble;
}
const call = { type: 'tool_call', status: 'resolved', toolCall: { id: 'c1', name: 'search', input: { q: 'x' } }, result: 'ok' };

interface Place {
    name: string;
    /** Every class it had before a kit could draw it: an app's stylesheet, and its tests, know them. */
    today: string;
    /** What the config has to say for it to be there. */
    config?(at: AparteConfig): void;
    mount(): void;
    selector: string;
    /** On screen between two gestures: no config comes late to it. */
    fleeting?: true;
}
const PLACES: Place[] = [
    {
        name: 'copy a block of code', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-code-copy',
        mount: () => { reply({ type: 'code', language: 'js', content: 'const a = 1;' }); }, selector: '.aparte-code-copy',
    },
    {
        name: 'copy a part of a tool call', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-tool-copy',
        config: (at) => at.setToolLineProvider(() => ({ details: true })),
        mount: () => { reply(call); }, selector: '.aparte-tool-copy',
    },
    {
        name: 'open what a tool call shows elsewhere', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-tool-open',
        config: (at) => at.setToolLineProvider(() => ({ label: 'Search', details: false, open: { label: 'Open it', onOpen() {} } })),
        mount: () => { reply(call); }, selector: '.aparte-tool-open',
    },
    {
        name: 'remove a file', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-thumb__remove',
        mount: () => {
            chat.insertAdjacentHTML('beforeend', '<aparte-composer><aparte-composer-attachments></aparte-composer-attachments></aparte-composer>');
            (chat.querySelector('aparte-composer') as HTMLElement & { addAttachments(f: File[]): void }).addAttachments([new File(['a'], 'report.pdf')]);
        },
        selector: '.aparte-thumb__remove',
    },
    {
        name: 'quote a selection', today: 'aparte-btn aparte-btn--surface aparte-btn--sm aparte-quote-btn',
        mount: () => {
            undo.push(setupQuoteSelection());
            chat.insertAdjacentHTML('beforeend', '<aparte-chat-viewport></aparte-chat-viewport>');
            (chat.querySelector('aparte-chat-viewport') as HTMLElement & { setMessages(m: AparteMessage[]): void }).setMessages([{ id: 'a1', role: 'assistant', content: 'It is mild in Lille.', timestamp: 1 }]);
            const words = document.createTreeWalker(chat.querySelector('.aparte-content')!, NodeFilter.SHOW_TEXT).nextNode()!;
            document.getSelection()!.setBaseAndExtent(words, 0, words, 5);
            document.dispatchEvent(new Event('selectionchange'));
        },
        selector: '.aparte-quote-btn', fleeting: true,
    },
    {
        name: 'the launcher, a round button', today: 'aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--lg aparte-btn--circle aparte-launcher__button',
        mount: () => { chat.insertAdjacentHTML('beforeend', '<aparte-launcher><div>Card</div></aparte-launcher>'); }, selector: '.aparte-launcher__button',
    },
    {
        name: 'the launcher, with a label', today: 'aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--lg aparte-btn--pill aparte-launcher__button',
        mount: () => { chat.insertAdjacentHTML('beforeend', '<aparte-launcher label="Help"><div>Card</div></aparte-launcher>'); }, selector: '.aparte-launcher__button',
    },
    {
        name: 'the gauge\'s reading', today: 'aparte-btn aparte-btn--ghost aparte-btn--sm aparte-context__toggle',
        mount: () => { chat.insertAdjacentHTML('beforeend', '<aparte-context window="1000" used="200"></aparte-context>'); }, selector: '.aparte-context__toggle',
    },
    {
        name: 'the action of the gauge\'s panel', today: 'aparte-btn aparte-btn--sm aparte-btn--surface aparte-context__action',
        config: (at) => at.setCompactor({ compact: () => new Promise(() => {}), settled: async () => {}, preview: () => ({ messages: 4, tokens: 5200 }) } as unknown as AparteCompactor),
        mount: () => {
            chat.insertAdjacentHTML('beforeend', '<aparte-context window="1000" used="900"></aparte-context>');
            chat.querySelector<HTMLElement>('.aparte-context__toggle')!.click();
        },
        selector: '.aparte-context__action',
    },
    {
        name: 'the next page of a source card', today: 'aparte-btn aparte-btn--icon aparte-btn--sm',
        mount: () => {
            const content = 'The sky is blue.';
            const source = (id: string) => ({ id, url: `https://${id}.example/`, title: id });
            reply({ type: 'text', content, sources: [source('one'), source('two')], citations: [{ end: content.length, sources: ['one', 'two'] }] });
            chat.querySelector<HTMLElement>('.aparte-citation')!.click();
            undo.push(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        },
        selector: '[data-aparte-card-part="next"]', fleeting: true,
    },
];
const classes = (el: Element): string[] => [...el.classList];

describe.each(PLACES)('$name', ({ today, config, mount, selector, fleeting }) => {
    const here = (): HTMLElement => {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) throw new Error(`nothing at ${selector}`);
        return el;
    };
    /** The class the place keeps whoever draws it: its events, its place and an app's stylesheet hold on to it. */
    const kept = today.split(' ').filter((c) => !OURS.test(c));

    it('wears our kit as it always has', () => {
        config?.(aparteGlobalConfig);
        mount();
        expect(classes(here())).toEqual(expect.arrayContaining(today.split(' ')));
        expect(here().className).not.toContain('aparte-n-');
    });

    it('with no kit, is drawn like the buttons around it, and wears nothing of our kit', () => {
        config?.(aparteGlobalConfig);
        aparteGlobalConfig.setKit(null);
        mount();
        expect(classes(here())).toEqual(expect.arrayContaining(['aparte-n-btn', ...kept]));
        expect(here().className).not.toMatch(OURS);
    });

    it('beside the components of a library, wears the classes it gives, else the plain drawing', () => {
        config?.(aparteGlobalConfig);
        aparteGlobalConfig.setKit(components());
        mount();
        expect(classes(here())).toEqual(expect.arrayContaining(['aparte-n-btn', ...kept]));
        aparteGlobalConfig.setKit(withClasses());
        expect(classes(here())).toEqual(expect.arrayContaining(['lib', ...kept]));
        expect(here().className).not.toMatch(/aparte-(btn|n-)/);
    });

    it('follows a kit set later, at once, and the focus stays on it', () => {
        config?.(aparteGlobalConfig);
        mount();
        here().focus();
        expect(document.activeElement).toBe(here());
        for (const [kit, worn] of [[null, 'aparte-n-btn'], [withClasses(), 'lib'], [aparteKit, 'aparte-btn']] as const) {
            aparteGlobalConfig.setKit(kit);
            expect(classes(here())).toEqual(expect.arrayContaining([worn, ...kept]));
            expect(here().className.match(/(^|\s)(aparte-btn|aparte-n-btn|lib)(?=\s|$)/g)).toHaveLength(1);
            expect(document.activeElement).toBe(here());
        }
        expect(classes(here())).toEqual(expect.arrayContaining(today.split(' ')));
    });

    it('follows the page\'s kit in a chat whose own config names none', () => {
        const own = new AparteConfig();
        config?.(own);
        attachConfig(chat, own);
        mount();
        aparteGlobalConfig.setKit(null);
        expect(classes(here())).toEqual(expect.arrayContaining(['aparte-n-btn', ...kept]));
        own.setKit(withClasses());
        expect(classes(here())).toEqual(expect.arrayContaining(['lib', ...kept]));
        aparteGlobalConfig.setKit(aparteKit); // no longer this chat's
        expect(classes(here())).toEqual(expect.arrayContaining(['lib', ...kept]));
    });

    it.skipIf(fleeting)('follows the kit of a config given after it was drawn, as a wrapper gives it', async () => {
        config?.(aparteGlobalConfig);
        mount();
        const own = new AparteConfig();
        config?.(own);
        own.setKit(withClasses());
        attachConfig(chat, own);
        await turn();
        expect(classes(here())).toEqual(expect.arrayContaining(['lib', ...kept]));
    });
});

it('"Copied" stays on the button while the kit changes under it', () => {
    PLACES[0]!.mount();
    const copy = document.querySelector<HTMLElement>('.aparte-code-copy')!;
    copy.click();
    const said = [copy.getAttribute('aria-label'), copy.innerHTML];
    aparteGlobalConfig.setKit(null);
    expect(classes(copy)).toContain('aparte-n-btn');
    expect([copy.getAttribute('aria-label'), copy.innerHTML]).toEqual(said);
    expect(copy.dataset['copied']).toBe('1');
});

describe('roleClass()', () => {
    it('is quiet unless asked, in every way of drawing', () => {
        expect(roleClass(document.body, 'button', 'root')).toBe('aparte-btn aparte-btn--ghost');
        expect(roleClass(document.body, 'button', 'root', { emphasis: 'solid', tone: 'danger', size: 'sm' })).toBe('aparte-btn aparte-btn--solid aparte-btn--danger aparte-btn--sm');
        aparteGlobalConfig.setKit(null);
        expect(roleClass(document.body, 'button', 'root', { emphasis: 'solid', tone: 'danger', size: 'sm' })).toBe('aparte-n-btn aparte-n-btn--solid aparte-n-btn--sm aparte-n--danger');
    });

    it('takes the role\'s own classes first, then the kit\'s `classes`, then the plain drawing\'s', () => {
        const root = (says: string) => ({ button: { root: says } });
        const ask = (kit: Partial<AparteKit>): string => {
            aparteGlobalConfig.setKit(library({ name: 'x', roles: {}, ...kit }));
            return roleClass(document.body, 'button', 'root');
        };
        expect(ask({ roles: root('of-the-role'), classes: root('apart') })).toBe('of-the-role');
        expect(ask({ roles: mounted, classes: root('apart') })).toBe('apart');
        expect(ask({ classes: root('apart') })).toBe('apart');
        expect(ask({ classes: { menu: { panel: 'm' } } })).toBe('aparte-n-btn aparte-n-btn--quiet aparte-n-btn--md');
    });

    it('gives the parts of a menu and of a dialog', () => {
        const parts = ['panel', 'item', 'body', 'description', 'group', 'status', 'chevron', 'badge'] as const;
        const at = document.body;
        expect(parts.map((part) => roleClass(at, 'menu', part))).toEqual(['aparte-menu', 'aparte-menu__item', 'aparte-menu__body', 'aparte-menu__description', 'aparte-menu__label', 'aparte-menu__status', 'aparte-menu__chevron', 'aparte-badge aparte-badge--sm aparte-menu__badge']);
        expect(roleClass(at, 'dialog', 'root', { size: 'lg' })).toBe('aparte-dialog aparte-dialog--lg');
        expect(roleClass(at, 'dialog', 'close')).toBe('aparte-btn aparte-btn--ghost aparte-btn--icon aparte-btn--sm aparte-dialog__close');
        aparteGlobalConfig.setKit(null);
        expect(parts.map((part) => roleClass(at, 'menu', part))).toEqual(['aparte-n-menu', 'aparte-n-item', 'aparte-n-body', 'aparte-n-note', 'aparte-n-group', 'aparte-n-note', 'aparte-n-chevron', 'aparte-n-badge']);
        expect(roleClass(at, 'dialog', 'root', { size: 'lg' })).toBe('aparte-n-dialog aparte-n-dialog--lg');
        expect(roleClass(at, 'dialog', 'title')).toBe('aparte-n-title');
    });

    it('a function of the kit is told what is drawn and where, and one that throws costs only its class', () => {
        const told: unknown[] = [];
        const asked = document.createElement('div');
        aparteGlobalConfig.setKit(library({ roles: { button: { root: (p, box) => { told.push(p, box); return 'x'; } } } }));
        roleClass(asked, 'button', 'root', { icon: 'copy', iconOnly: true });
        expect(told[0]).toMatchObject({ label: '', icon: 'copy', iconOnly: true, emphasis: 'quiet', tone: 'neutral', size: 'md', disabled: false });
        expect(told[1]).toBe(asked);
        // A config in place of an element: a box nobody has to look for.
        roleClass(aparteGlobalConfig, 'button', 'root');
        expect(told[3]).toBeInstanceOf(HTMLElement);
        aparteGlobalConfig.setKit(library({ name: 'broken', roles: { button: { root: () => { throw new Error('no'); } } } }));
        expect(roleClass(asked, 'button', 'root')).toContain('aparte-n-btn');
    });

    it('a kit written for another contract draws none of it, as for a role', () => {
        aparteGlobalConfig.setKit({ contract: 99, name: 'later', roles: { button: { root: 'later' } }, classes: { button: { root: 'later' } } });
        expect(roleClass(document.body, 'button', 'root')).toContain('aparte-n-btn');
    });
});
