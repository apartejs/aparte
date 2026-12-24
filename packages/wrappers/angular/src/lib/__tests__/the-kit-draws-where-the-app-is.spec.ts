/**
 * A kit of Angular components is drawn where the wrapper is: what the chat shows sees what the app
 * provides above it, in the chat, in the list of conversations and in a dialog. React's suite of
 * the same name says the same of its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@angular/compiler';
import { Component, InjectionToken, Injector, ViewEncapsulation, computed, inject, input, provideZonelessChangeDetection, signal, type OnDestroy, type Type, type WritableSignal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ɵSharedStylesHost } from '@angular/platform-browser';
import { AparteConfig, aparteGlobalConfig, mountButton, mountDialog, mountMenu, registerAllComponents, type AparteKit } from '@aparte/core';
import { mountedRoles, type RoleProps } from '@aparte/core/kit';
import { defineKit, ROLE_SLOT, type RoleView } from '../../../kit/src/index';
import { AparteConversationListDirective } from '../../generated/element.directives';
import { AparteChatComponent } from '../aparte-chat.component';
import { AparteUiComponent } from '../aparte-ui.component';

registerAllComponents();

const THEME = new InjectionToken<WritableSignal<string>>('theme');

@Component({
    selector: 'kit-button', standalone: true,
    template: `<button data-aparte-part="root" data-kit="button" [attr.data-dir]="slot.dir" [disabled]="props().disabled" (click)="props().onAct()">{{ said() }}</button>`,
})
class KitButton implements RoleView<'button'> {
    readonly props = input.required<RoleProps<HTMLElement>['button']>();
    readonly slot = inject(ROLE_SLOT);
    private readonly theme = inject(THEME, { optional: true });
    readonly said = computed(() => {
        if (this.props().label === 'Bad') throw new Error('no');
        return `${this.props().label}, ${this.theme?.() ?? 'no app around'}`;
    });
}
@Component({ selector: 'kit-other-button', standalone: true, template: `<button data-aparte-part="root" data-kit="other">other {{ props().label }}</button>` })
class OtherButton implements RoleView<'button'> { readonly props = input.required<RoleProps<HTMLElement>['button']>(); }
@Component({
    selector: 'kit-dialog', standalone: true,
    template: `@if (props().open) { <div role="dialog" data-kit="dialog">{{ props().title }}, {{ theme?.() ?? 'no app around' }}</div> }`,
})
class KitDialog implements RoleView<'dialog'> {
    readonly props = input.required<RoleProps<HTMLElement>['dialog']>();
    readonly theme = inject(THEME, { optional: true });
}
@Component({ selector: 'kit-menu', standalone: true, template: `@if (props().open) { <button id="entry" (click)="props().onAct('a')">A</button> }` })
class KitMenu implements RoleView<'menu'> { readonly props = input.required<RoleProps<HTMLElement>['menu']>(); }

const kit = (name = 'angular', component: Type<RoleView<'button'>> = KitButton): AparteKit =>
    defineKit({ contract: 1, name, roles: { button: { component }, dialog: { component: KitDialog } } });

@Component({
    selector: 'app-page', standalone: true, imports: [AparteChatComponent, AparteUiComponent, AparteConversationListDirective],
    template: `
      <aparte-conversation-list [conversations]="rows" />
      <aparte-ui name="aparte-composer-toolbar" />
      <aparte-chat />
      @for (config of configs; track $index) { <aparte-chat [config]="config" /> }
    `,
})
class Page {
    rows = [{ id: 'a', title: 'One' }];
    /** One more chat for each, with a config of its own. */
    configs: AparteConfig[] = [];
}

const settle = (ms = 20): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** A button asked for by something of core inside `host`, as a plugin does. */
function ask(host: Element, label = 'Copy') {
    const box = host.appendChild(document.createElement('div'));
    return { box, handle: mountButton(box, { label, onAct() {} }, { owner: box }) };
}
const text = (el: Element): string => el.textContent!.trim();
const chatOf = (root: ParentNode = document): HTMLElement => root.querySelector<HTMLElement>('aparte-chat')!;

let pages: ComponentFixture<Page>[] = [];
async function show(configs: AparteConfig[] = []): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Page);
    fixture.componentInstance.configs = configs;
    pages.push(fixture);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
}

/** TestBed leaves the element of a destroyed page where it was; an app does not. */
function leave(page: ComponentFixture<Page>): void {
    page.destroy();
    (page.nativeElement as HTMLElement).remove();
}

const theme = signal('day');
beforeEach(() => {
    theme.set('day');
    TestBed.configureTestingModule({ imports: [Page], providers: [provideZonelessChangeDetection(), { provide: THEME, useValue: theme }] });
    aparteGlobalConfig.setKit(kit());
});
afterEach(async () => {
    for (const page of pages) leave(page);
    pages = [];
    document.body.replaceChildren();
    await settle(150);
    expect(mountedRoles().stray, 'nothing left behind').toEqual([]);
    aparteGlobalConfig.setKit(null);
});

describe('what the app provides', () => {
    it('is seen in the chat, in the list, in an element of <aparte-ui> and in a dialog, and followed when it changes', async () => {
        const root = await show();
        await settle();
        const asked = [chatOf(root), root.querySelector('aparte-conversation-list')!, root.querySelector('aparte-composer-toolbar')!].map((place) => ask(place));
        const box = chatOf(root).appendChild(document.createElement('div'));
        mountDialog(box, { title: 'Sure?', closeLabel: 'Close', open: true }, { owner: box });
        await settle();
        expect(asked.map((one) => text(one.box))).toEqual(['Copy, day', 'Copy, day', 'Copy, day']);
        expect(text(box)).toBe('Sure?, day');
        theme.set('night');
        await settle();
        expect(asked.map((one) => text(one.box))).toEqual(['Copy, night', 'Copy, night', 'Copy, night']);
        expect(text(box)).toBe('Sure?, night');
    });

    it('is not there for a tag written by hand: the kit draws all the same, in an application of its own', async () => {
        const chat = document.body.appendChild(document.createElement('div'));
        chat.setAttribute('data-aparte-chat', '');
        const { box } = ask(chat);
        await vi.waitFor(() => expect(text(box)).toBe('Copy, no app around'));
    });
});

describe('the kit', () => {
    it('given after the chat, taken away and given back, draws what is on the screen each time', async () => {
        aparteGlobalConfig.setKit(null);
        const root = await show();
        const { box } = ask(chatOf(root));
        expect(box.querySelector('.aparte-n-btn')).not.toBeNull();
        for (const now of [kit(), null, kit()]) {
            aparteGlobalConfig.setKit(now);
            await settle();
            expect(box.querySelectorAll('button')).toHaveLength(1);
            expect(text(box)).toBe(now ? 'Copy, day' : 'Copy');
        }
    });

    it('two chats, two configs: each its own kit', async () => {
        const [left, right] = [new AparteConfig(), new AparteConfig()];
        left.setKit(kit('left', OtherButton));
        right.setKit(null);
        const root = await show([left, right]);
        const asked = [...root.querySelectorAll('aparte-chat')].map((chat) => ask(chat));
        await settle();
        expect(asked.map((one) => text(one.box))).toEqual(['Copy, day', 'other Copy', 'Copy']);
    });

    it('unmounted and mounted again five times, the chat leaves nothing behind', async () => {
        const before = mountedRoles().live;
        for (let i = 0; i < 5; i++) {
            ask(chatOf(await show()));
            await settle();
            leave(pages.pop()!);
            await settle(150);
            expect(mountedRoles()).toMatchObject({ live: before, stray: [] });
        }
        expect(document.querySelector('[data-aparte-layer]')).toBeNull();
    });
});

describe('a component', () => {
    it('that throws as it draws leaves the browser\'s element, and its neighbour lives', async () => {
        const heard = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}));
        const root = await show();
        const [bad, good] = [ask(chatOf(root), 'Bad'), ask(chatOf(root), 'Good')];
        await settle();
        expect(text(bad.box.querySelector('.aparte-n-btn')!)).toBe('Bad');
        expect(text(good.box)).toBe('Good, day');
        for (const spy of heard) spy.mockRestore();
    });

    it('taken away still reads its injector a turn later, as `animate.leave` does', async () => {
        const late: unknown[] = [];
        @Component({ selector: 'kit-leaving', standalone: true, template: '<button data-aparte-part="root">x</button>' })
        class Leaving implements RoleView<'button'>, OnDestroy {
            readonly props = input.required<RoleProps<HTMLElement>['button']>();
            private readonly injector = inject(Injector);
            ngOnDestroy(): void {
                queueMicrotask(() => { try { late.push(this.injector.get(ROLE_SLOT).role); } catch (error) { late.push(error); } });
            }
        }
        aparteGlobalConfig.setKit(kit('angular', Leaving));
        const { handle } = ask(chatOf(await show()));
        await settle();
        handle.destroy();
        await settle();
        expect(late).toContain('button');
        expect(late.filter((one) => one instanceof Error)).toEqual([]);
    });

    it('has let go of what is open when a choice acts, inside the same call', async () => {
        const seen: boolean[] = [];
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'angular', roles: { menu: { component: KitMenu } } }));
        const root = await show();
        const box = chatOf(root).appendChild(document.createElement('div'));
        const asked = { label: 'M', entries: [{ id: 'a', label: 'A' }], onAct: () => { seen.push(document.getElementById('entry') !== null); } };
        const handle = mountMenu(box, { ...asked, open: true, onOpenChange: (open) => handle.update({ ...asked, open }) }, { owner: box });
        await settle();
        document.getElementById('entry')!.click();
        expect(seen, 'the entry was gone when the choice acted').toEqual([false]);
    });

    it('in a shadow root wears its own styles: Angular\'s key for them is not a public one', async () => {
        @Component({ selector: 'kit-styled', standalone: true, template: `<button data-aparte-part="root">x</button>`, styles: [`button { outline: 7px solid red }`] })
        class Styled implements RoleView<'button'> { readonly props = input.required<RoleProps<HTMLElement>['button']>(); }
        aparteGlobalConfig.setKit(kit('styled', Styled));
        const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
        const place = root.appendChild(document.createElement('div'));
        const mine = (): number => [...root.querySelectorAll('style')].filter((el) => el.textContent!.includes('7px solid red')).length;
        ask(place);
        await vi.waitFor(() => expect(mine()).toBe(1));
        // The rows of a thread come and go as one scrolls: one copy of the styles for all of them.
        for (let i = 0; i < 3; i++) {
            const { handle } = ask(place);
            await settle();
            handle.destroy();
        }
        expect(mine()).toBe(1);
    });

    it('leaves a shadow root the app draws in to the app: its styles outlive the last role', async () => {
        @Component({ selector: 'app-shadow', standalone: true, encapsulation: ViewEncapsulation.ShadowDom, template: `<div></div>`, styles: [`div { outline: 3px solid blue }`] })
        class Shadow {}
        @Component({ selector: 'kit-plain', standalone: true, template: `<button data-aparte-part="root">x</button>` })
        class Plain implements RoleView<'button'> { readonly props = input.required<RoleProps<HTMLElement>['button']>(); }
        aparteGlobalConfig.setKit(kit('plain', Plain));
        const page = TestBed.createComponent(Shadow);
        page.detectChanges();
        const styles = TestBed.inject(ɵSharedStylesHost) as unknown as { hosts: Set<Node> };
        const root = (page.nativeElement as HTMLElement).shadowRoot!;
        expect(styles.hosts.has(root)).toBe(true);
        // What a wrapper's element leaves for the kit: the way into the app it stands in.
        (page.nativeElement as unknown as Record<symbol, Injector>)[Symbol.for('aparte.angular')] = TestBed.inject(Injector);
        const { box, handle } = ask(root.querySelector('div')!);
        await vi.waitFor(() => expect(box.querySelector('kit-plain')).not.toBeNull());
        handle.destroy();
        expect(styles.hosts.has(root), 'Angular still writes the app\'s styles there').toBe(true);
    });
});
