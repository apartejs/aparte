/** A session in Angular: see the story it plays. */
import { it } from 'vitest';
import '@angular/compiler';
import { Component, OnInit, computed, inject, input, provideExperimentalZonelessChangeDetection, signal, Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteChatSession, type AparteConfig, type AparteConversationManager, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { injectChatSession } from '../chat-session';
import { aListTheParentHolds, aSessionTheAppKeeps, aSessionTheComponentMakes, type SessionPage, type View } from './a-session-in-the-wrapper';

registerAllComponents();
type Make = { config: AparteConfig; manager: AparteConversationManager; id?: string };
let made: AparteChatSession;

@Component({
    selector: 'app-own', standalone: true, imports: [AparteChatComponent],
    template: `@if (session(); as s) { <aparte-chat id="own" [session]="s" /> }`,
})
class Own implements OnInit {
    readonly make = input.required<Make>();
    readonly session = signal<AparteChatSession | null>(null);
    private readonly _injector = inject(Injector);
    ngOnInit(): void {
        const { config, manager, id } = this.make();
        made = runInInjectionContext(this._injector, () => injectChatSession({ config, conversation: { manager, ...(id ? { id } : {}) } }));
        this.session.set(made);
    }
}

@Component({
    standalone: true, imports: [AparteChatComponent, Own],
    template: `
        @for (make of own(); track make.id) { <app-own [make]="make" /> }
        @if (kept(); as k) {
            @if (k.held) { <aparte-chat id="w" [session]="k.session" [(messages)]="list" /> } @else { <aparte-chat id="w" [session]="k.session" /> }
        }`,
})
class Page {
    readonly view = signal<View>(null);
    readonly list = signal<AparteMessage[]>([]);
    readonly own = computed(() => { const v = this.view(); return v && 'make' in v ? [v.make] : []; });
    readonly kept = computed(() => { const v = this.view(); return v && 'session' in v ? v : null; });
}

async function open(first: View): Promise<SessionPage> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
    const page = TestBed.createComponent(Page);
    const root = page.nativeElement as HTMLElement;
    document.body.append(root);
    page.componentInstance.view.set(first);
    await page.whenStable();
    return {
        root,
        show: (next) => { page.componentInstance.view.set(next); return page.whenStable(); },
        setList: (change) => { page.componentInstance.list.update(change); return page.whenStable(); },
        made: () => made,
        unmount: () => page.destroy(),
    };
}

it('one the app keeps goes on unseen, and another takes its place', () => aSessionTheAppKeeps(open));
it('a list the parent holds stays an order', () => aListTheParentHolds(open));
it('one the component makes is closed with it', () => aSessionTheComponentMakes(open));
