import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@angular/compiler';
import { AfterViewInit, ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, ElementRef, provideZonelessChangeDetection, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AparteChatComponent } from '../aparte-chat.component';
import { AparteBubbleDirective } from '../aparte-bubble.directive';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteConfig, AparteConversationManager, resolveConfig, aparteGlobalConfig } from '@aparte/core';
import type { AparteConversation, AparteStorageAdapter } from '@aparte/core';

/**
 * The smallest thing the conversation lifecycle needs: somewhere to put a
 * conversation. Without a manager on the resolved config the controller runs in
 * degraded mode — the optimistic user bubble still appears and NOTHING is created —
 * so `conversationCreated` can only be asserted with one registered.
 */
async function memoryManager(): Promise<AparteConversationManager> {
    const store = new Map<string, AparteConversation>();
    const adapter: AparteStorageAdapter = {
        async loadAll() { return [...store.values()]; },
        async save(c) { store.set(c.id, c); },
        async delete(id) { store.delete(id); },
    };
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    return manager;
}

// Register aparté web components so setContent/setSegments exist on bubble elements
registerAllComponents();
/**
 * jsdom implements no `URL.revokeObjectURL`, and core's revoker is written to skip
 * when there is none — so the attachment test has to install one, and take it back out
 * afterwards rather than leave the page half-implemented for the next test.
 */
function stubRevokeObjectURL() {
    const revoke = vi.fn();
    (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL = revoke;
    return revoke;
}
afterEach(() => { delete (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL; });


// Host that projects a custom composer into <aparte-chat> via the composer slot.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [messages]="[]"><div slot="composer" class="my-custom-composer">custom</div></aparte-chat>`,
})
class CustomComposerHost { }

// Same, with `attachments` set: the opt-in must not reach projected markup.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [messages]="[]" attachments><div slot="composer" class="my-custom-composer">custom</div></aparte-chat>`,
})
class AttachmentsWithCustomComposerHost { }

// Host that renders a custom bubble per message via [bubbleTemplate].
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `
      <aparte-chat [messages]="messages" [bubbleTemplate]="tpl"></aparte-chat>
      <ng-template #tpl let-message>
        <div class="my-bubble" [attr.data-id]="message.id">{{ message.content }}</div>
      </ng-template>
    `,
})
class BubbleTemplateHost { messages: AparteMessage[] = []; }

// Host projecting the two slots this spec never covered: `empty-state`, which no
// wrapper tested at all despite all four examples filling it, and
// `above-composer`, which the other three wrappers assert and Angular did not.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `
      <aparte-chat [messages]="messages">
        <div slot="empty-state" class="welcome-block">welcome</div>
        <div slot="above-composer" class="above-banner">banner</div>
      </aparte-chat>
    `,
})
class SlotHost { messages: AparteMessage[] = []; }

// Host using the BARE boolean-attribute form — exactly what the docs/README show.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [messages]="[]" centerWhenEmpty disabled></aparte-chat>`,
})
class BareBooleanAttrHost { }

// What a component projected into the empty state does on mount: talk to a core element it
// rendered. The empty state sits in an @if, built in the chat's update pass, after its host
// binding — and this hook runs before the chat's own ngAfterViewInit.
@Component({
    selector: 'app-mount-probe',
    standalone: true,
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<aparte-composer-send #send></aparte-composer-send>`,
})
class MountProbe implements AfterViewInit {
    static drawn: boolean | null = null;
    readonly send = viewChild.required<ElementRef<HTMLElement>>('send');
    ngAfterViewInit(): void { MountProbe.drawn = !!this.send().nativeElement.querySelector('button'); }
}

@Component({
    standalone: true,
    imports: [AparteChatComponent, MountProbe],
    template: `<aparte-chat><app-mount-probe slot="empty-state" /></aparte-chat>`,
})
class EmptyStateProbeHost { }

// Two-way binding, the Angular idiom for a list the chat both reads and reports.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [(messages)]="messages"></aparte-chat>`,
})
class TwoWayHost {
    messages: AparteMessage[] = [{ id: '1', role: 'assistant', content: 'Hel', timestamp: 0 }];
    readonly chat = viewChild.required(AparteChatComponent);
}

// The same binding as the docs show it, in the parent Angular 22 makes by default: OnPush.
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<aparte-chat [(messages)]="messages"></aparte-chat>`,
})
class SignalTwoWayHost {
    readonly messages = signal<AparteMessage[]>([]);
    readonly chat = viewChild.required(AparteChatComponent);
}

// The bubble template written as content, the Angular idiom for a per-item template.
@Component({
    standalone: true,
    imports: [AparteChatComponent, AparteBubbleDirective],
    template: `
      <aparte-chat [messages]="messages">
        <ng-template aparteBubble let-message>
          <div class="my-bubble" [attr.data-id]="message.id">{{ message.content }}</div>
        </ng-template>
      </aparte-chat>
    `,
})
class BubbleDirectiveHost { messages: AparteMessage[] = []; }

// Both forms at once: the input wins, as the docs promise.
@Component({
    standalone: true,
    imports: [AparteChatComponent, AparteBubbleDirective],
    template: `
      <aparte-chat [messages]="messages" [bubbleTemplate]="tpl">
        <ng-template aparteBubble let-message><div class="from-directive">{{ message.content }}</div></ng-template>
      </aparte-chat>
      <ng-template #tpl let-message><div class="from-input">{{ message.content }}</div></ng-template>
    `,
})
class BubbleBothHost { messages: AparteMessage[] = []; }

// Mock browser APIs
if (typeof window !== 'undefined' && typeof HTMLElement !== 'undefined' && !Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'scrollToBottom')) {
    (HTMLElement.prototype as unknown as Record<string, unknown>).scrollToBottom = vi.fn();
}

describe('AparteChatComponent (Angular Wrapper)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AparteChatComponent]
        }).compileComponents();
    });

    const mockMessages: AparteMessage[] = [
        { id: '1', role: 'user', content: 'Hello', timestamp: Date.now() },
        { id: '2', role: 'assistant', content: 'Hi there!', timestamp: Date.now() + 1000 }
    ];

    it('renders correct number of messages', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);

        (fixture.componentRef as any).setInput('messages', mockMessages);

        fixture.detectChanges();
        await fixture.whenStable();

        const bubbles = fixture.nativeElement.querySelectorAll('aparte-chat-bubble');
        expect(bubbles.length).toBe(2);
        expect(bubbles[0].getAttribute('message-id')).toBe('1');
        expect(bubbles[1].getAttribute('message-id')).toBe('2');
    });

    it('overlayComposer puts overlay-composer on the inner shell; off by default', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();
        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.hasAttribute('overlay-composer')).toBe(false);

        (fixture.componentRef as any).setInput('overlayComposer', true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(box.getAttribute('overlay-composer')).toBe('');
    });

    it('adds --auto-center + data-aparte-empty only while centerWhenEmpty and empty', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('centerWhenEmpty', true);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();

        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
        expect(box.getAttribute('data-aparte-empty')).toBe('');

        // First message → the empty flag drops (composer slides to the bottom).
        (fixture.componentRef as any).setInput('messages', mockMessages);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
    });

    it('never opts in when centerWhenEmpty is off (default)', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();
        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(false);
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
    });

    // Parity across the four wrappers: an empty assistant message with NO status is
    // a reply on its way (core's `isAwaitingReply`), so the bubble renders in-flight.
    it('marks an empty assistant message (no status) as awaiting a reply', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', [{ id: 'a1', role: 'assistant', content: '', timestamp: 0 }]);
        fixture.detectChanges();
        await fixture.whenStable();
        const bubble = fixture.nativeElement.querySelector('aparte-chat-bubble[message-id="a1"]');
        expect(bubble.getAttribute('streaming')).toBe('');
    });

    // Attachments are opt-in across core and all four wrappers: the picker is only
    // honest when the host consumes `detail.files` (an AparteClient does; a
    // hand-rolled loop must). Same three assertions in every wrapper's suite so a
    // divergence in one of them fails the gate.
    it('mounts no attachment primitives by default', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('aparte-composer-add-attachment')).toBeNull();
        expect(fixture.nativeElement.querySelector('aparte-composer-attachments')).toBeNull();
    });

    // The testing contract's root: `[data-aparte-chat]` finds the chat in every framework. React, Vue
    // and Svelte render it on their root div; Angular's root is this host, the <aparte-chat> tag.
    it('is [data-aparte-chat], the root a test starts from', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.matches('[data-aparte-chat]')).toBe(true);
        expect(host.querySelector('[role="textbox"]'), 'and the field is inside it').not.toBeNull();
    });

    // Parity with core's <aparte-chat>, whose default composition ships the presenter.
    it('renders the elicitation presenter inside the host by default, before the composer', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();
        // The Angular host IS the <aparte-chat> tag; the sized container is its first child.
        const container = (fixture.nativeElement as HTMLElement).querySelector('.aparte-chat-container')!;
        const presenter = container.querySelector(':scope > aparte-elicitation');
        expect(presenter).not.toBeNull();
        // What an app puts above the message box stands between the two.
        const composer = container.querySelector(':scope > aparte-composer')!;
        expect(presenter!.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('omits the presenter with [elicitation]="false"', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('elicitation', false);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('aparte-elicitation')).toBeNull();
    });

    // An unset binding (a field of an options object that is not always set) keeps the default,
    // as in React, Vue and Svelte. `booleanAttribute(undefined)` is false: [elicitation] left no
    // presenter, so every call needing approval aborted with nothing to click, and
    // [submitOnEnter] wrote "false", so Enter inserted a newline instead of sending.
    it('an unset [elicitation] and [submitOnEnter] keep their default: ON', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('elicitation', undefined);
        (fixture.componentRef as any).setInput('submitOnEnter', undefined);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('aparte-elicitation')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('aparte-composer')?.getAttribute('submit-on-enter')).not.toBe('false');
    });

    it('mounts the picker and the chips strip with attachments', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('attachments', true);
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.aparte-composer-shell > aparte-composer-attachments')).not.toBeNull();
        const row = host.querySelector('.aparte-composer-row')!;
        expect(row.firstElementChild!.tagName.toLowerCase()).toBe('aparte-composer-add-attachment');
    });

    it('leaves a projected composer alone even with attachments', async () => {
        const fixture = TestBed.createComponent(AttachmentsWithCustomComposerHost);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('.my-custom-composer')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('aparte-composer-add-attachment')).toBeNull();
    });

    it('renders a custom bubble via [bubbleTemplate] in place of the native one', async () => {
        const fixture = TestBed.createComponent(BubbleTemplateHost);
        fixture.componentInstance.messages = mockMessages;
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('aparte-chat-bubble').length).toBe(0);
        const custom = host.querySelectorAll('.my-bubble');
        expect(custom.length).toBe(2);
        expect(custom[0].getAttribute('data-id')).toBe('1');
        expect(custom[0].textContent?.trim()).toBe('Hello');
    });

    it('re-renders the custom bubble when message content changes (streaming channel)', async () => {
        const fixture = TestBed.createComponent(BubbleTemplateHost);
        fixture.componentInstance.messages = [{ id: '1', role: 'assistant', content: 'Hel', timestamp: 0 }];
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('.my-bubble')?.textContent?.trim()).toBe('Hel');

        fixture.componentInstance.messages = [{ id: '1', role: 'assistant', content: 'Hello world', timestamp: 0 }];
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('.my-bubble')?.textContent?.trim()).toBe('Hello world');
    });

    it('an <ng-template aparteBubble> draws each message in place of the native bubble', async () => {
        const fixture = TestBed.createComponent(BubbleDirectiveHost);
        fixture.componentInstance.messages = mockMessages;
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('aparte-chat-bubble').length).toBe(0);
        const custom = host.querySelectorAll('.my-bubble');
        expect(custom.length).toBe(2);
        expect(custom[1].getAttribute('data-id')).toBe('2');
        expect(custom[1].textContent?.trim()).toBe('Hi there!');
    });

    it('[bubbleTemplate] wins over an <ng-template aparteBubble>', async () => {
        const fixture = TestBed.createComponent(BubbleBothHost);
        fixture.componentInstance.messages = mockMessages;
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.from-input').length).toBe(2);
        expect(host.querySelectorAll('.from-directive').length).toBe(0);
    });

    it('two-way [(messages)] carries a change the chat makes back to the parent', async () => {
        const fixture = TestBed.createComponent(TwoWayHost);
        fixture.detectChanges();
        await fixture.whenStable();

        fixture.componentInstance.chat().updateMessage('1', { content: 'Hello world' });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.componentInstance.messages[0]?.content).toBe('Hello world');
        expect(fixture.nativeElement.querySelector('aparte-chat-bubble')?.getAttribute('content')).toBe('Hello world');
    });

    it("two-way [(messages)]: the chat's own echo does not undo an append made in the same tick", async () => {
        // A retry, or core's append after a flush of buffered chunks: the truncate emits, the
        // append does not, and the parent's field comes back through [messages] with the
        // truncated list only.
        const fixture = TestBed.createComponent(TwoWayHost);
        fixture.componentInstance.messages = [
            { id: 'u1', role: 'user', content: 'Hi', timestamp: 0 },
            { id: 'a0', role: 'assistant', content: 'Old', timestamp: 1 },
        ];
        fixture.detectChanges();
        await fixture.whenStable();
        const chat = fixture.componentInstance.chat();

        chat.truncateResponsesAfter('u1');
        chat.appendMessage({ id: 'a1', role: 'assistant', content: '', status: 'pending', timestamp: 2 });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(chat.messages().map((m) => m.id)).toEqual(['u1', 'a1']);
        chat.updateLastMessage('Hello', { append: true });
        expect(chat.messages().find((m) => m.id === 'u1')?.content).toBe('Hi');
        expect(chat.messages().find((m) => m.id === 'a1')?.content).toBe('Hello');
    });

    it('two-way [(messages)]: a list the parent restores is drawn, even one the chat reported earlier', async () => {
        // A new conversation, then the first one reopened from where the parent kept it.
        const fixture = TestBed.createComponent(TwoWayHost);
        fixture.detectChanges();
        await fixture.whenStable();
        const chat = fixture.componentInstance.chat();
        chat.updateMessage('1', { content: 'Hello' });
        fixture.detectChanges();
        await fixture.whenStable();
        const saved = fixture.componentInstance.messages;
        expect(saved[0]?.content).toBe('Hello');

        fixture.componentInstance.messages = [];
        fixture.detectChanges();
        await fixture.whenStable();
        expect(chat.messages()).toEqual([]);

        fixture.componentInstance.messages = saved;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(chat.messages().map((m) => m.content)).toEqual(['Hello']);
    });

    it("a client-only render holds nothing: an empty-state component sees live elements in its ngAfterViewInit", async () => {
        MountProbe.drawn = null;
        const fixture = TestBed.createComponent(EmptyStateProbeHost);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(MountProbe.drawn).toBe(true);
        expect(fixture.nativeElement.querySelector('aparte-chat')?.hasAttribute('defer-hydration')).toBe(false);
    });

    it('a parent write to [messages] is drawn and emits nothing back', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const changed: AparteMessage[][] = [];
        fixture.componentInstance.messagesChange.subscribe((m: AparteMessage[]) => changed.push(m));
        fixture.componentRef.setInput('messages', mockMessages);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelectorAll('aparte-chat-bubble').length).toBe(2);
        expect(changed).toHaveLength(0);
    });

    it('projects custom composer content in place of the default shell', async () => {
        const fixture = TestBed.createComponent(CustomComposerHost);
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.my-custom-composer')).not.toBeNull();
        expect(host.querySelector('.aparte-composer-shell')).toBeNull();
    });

    it('projects empty-state and above-composer, and drops empty-state on the first message', async () => {
        // `empty-state`'s contract is two halves ("Replaced by the message list on the
        // first message") and the second is the one that silently rots: a welcome block
        // still showing under a live conversation is the visible bug.
        const fixture = TestBed.createComponent(SlotHost);
        fixture.detectChanges();
        await fixture.whenStable();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.welcome-block')).not.toBeNull();

        // above-composer renders before the composer element, same as the other three.
        const banner = host.querySelector('.above-banner')!;
        const composer = host.querySelector('aparte-composer')!;
        expect(banner).not.toBeNull();
        expect(banner.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        fixture.componentInstance.messages = mockMessages;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(host.querySelector('.welcome-block')).toBeNull();
        // The banner is NOT tied to emptiness — it must survive the first message.
        expect(host.querySelector('.above-banner')).not.toBeNull();
    });

    it('coerces BARE boolean attributes — the form the docs show — via booleanAttribute', async () => {
        // Angular passes a bare attribute as the literal string '' (falsy), so without
        // `transform: booleanAttribute` the documented `<aparte-chat centerWhenEmpty>`
        // silently did nothing (and doesn't type-check under strictTemplates).
        // React/Vue/Svelte all treat a bare boolean prop as true by framework convention.
        const fixture = TestBed.createComponent(BareBooleanAttrHost);
        fixture.detectChanges();
        await fixture.whenStable();

        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        const composer = fixture.nativeElement.querySelector('aparte-composer') as HTMLElement;
        expect(composer.hasAttribute('disabled')).toBe(true);
    });

    it('declares the toolbar empty when nothing is projected into it', async () => {
        // Angular divergence, deliberate and now harmless: React/Vue/Svelte omit the
        // toolbar NODE entirely (they can test slot presence — $slots / $$slots /
        // props). Angular has no equivalent for `<ng-content select="[slot=…]">`:
        // content queries match directives, not CSS selectors, and the projected nodes
        // aren't attached until the ng-content itself renders, so a "does anything
        // project?" check would be circular. The element is therefore always rendered.
        //
        // What changed with <aparte-composer-toolbar>: the row no longer depends on
        // `:empty` — the element reflects `data-empty` from its own element children, so
        // the stylesheet hides it whatever the whitespace situation. Asserting the
        // ATTRIBUTE rather than `childNodes.length` also stops this test from resting on
        // Angular's `preserveWhitespaces: false` default, which is a compiler setting a
        // consumer can flip.
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        fixture.detectChanges();
        await fixture.whenStable();

        const toolbar = fixture.nativeElement.querySelector('aparte-composer-toolbar') as HTMLElement;
        expect(toolbar).not.toBeNull();
        expect(toolbar.hasAttribute('data-empty')).toBe(true);
    });

    it('renders aparte-chat-status reflecting isTyping (parity with React/Vue/Svelte)', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('isTyping', false);
        fixture.detectChanges();
        await fixture.whenStable();

        const status = fixture.nativeElement.querySelector('aparte-chat-status') as HTMLElement;
        expect(status).not.toBeNull();
        expect(status.getAttribute('visible')).toBeNull();

        (fixture.componentRef as any).setInput('isTyping', true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(status.getAttribute('visible')).toBe('');
        // The word comes from the locale (it was 'Assistant is thinking...' in every language).
        expect(status.getAttribute('text')).toBe('Typing');
    });

    it('emits messageSent when aparte-send event is received', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;

        let emitted: any = null;
        component.messageSent.subscribe(val => emitted = val);

        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector('aparte-composer');
        const detail = { content: 'New message', timestamp: Date.now() };

        if (input) {
            const event = new CustomEvent('aparte-send', {
                detail,
                bubbles: true,
                composed: true
            });
            input.dispatchEvent(event);
        }

        expect(emitted).toEqual(detail);
    });

    it('emits action for a bubbling aparte-action DOM event', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;

        let emitted: any = null;
        component.action.subscribe((v: any) => emitted = v);

        (fixture.componentRef as any).setInput('messages', mockMessages);
        fixture.detectChanges();
        await fixture.whenStable();

        // A custom bubble action (registerAction with zones:['bubble']) dispatches
        // aparte-action, which bubbles to the host — the wrapper re-emits it as the
        // typed `action` output.
        const bubble = fixture.nativeElement.querySelector('aparte-chat-bubble') as HTMLElement;
        expect(bubble).not.toBeNull();
        bubble.dispatchEvent(new CustomEvent('aparte-action', {
            detail: { actionId: 'share', messageId: '1', role: 'user' },
            bubbles: true, composed: true,
        }));

        expect(emitted?.actionId).toBe('share');
    });

    it('emits typingChange when the host toggles the typing indicator (parity with React/Vue/Svelte)', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;

        let emitted: boolean | null = null;
        component.typingChange.subscribe((v: boolean) => emitted = v);

        (fixture.componentRef as any).setInput('messages', [
            { id: '1', role: 'assistant', content: '', timestamp: 0 },
        ]);
        (fixture.componentRef as any).setInput('isTyping', true);
        fixture.detectChanges();
        await fixture.whenStable();

        // updateLastMessage(..., { append: true }) makes the host flip typing off.
        component.updateLastMessage('token', { append: true });
        expect(emitted).toBe(false);
    });

    it('exposes public API methods', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        expect(component.injectTokenStream).toBeDefined();
        // Parity with React/Vue/Svelte (the canonical AparteChatImperativeApi).
        expect(typeof component.scrollToBottom).toBe('function');
        expect(typeof component.focusInput).toBe('function');
        expect(typeof component.setConversationId).toBe('function');
        expect(typeof component.getViewport).toBe('function');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(() => { component.scrollToBottom(); component.focusInput(); }).not.toThrow();
    });

    it('getViewport() returns the <aparte-chat-viewport> element (cross-wrapper accessor)', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const viewport = fixture.componentInstance.getViewport();
        expect(viewport).not.toBeNull();
        expect(viewport!.tagName.toLowerCase()).toBe('aparte-chat-viewport');
    });

    it('injectTokenStream feeds the host from an AsyncIterable AND from an RxJS Observable', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const component = fixture.componentInstance;

        // Intercept at the wrapper/host seam: what matters HERE is that both
        // input shapes reach `streamTokens` as a working AsyncIterable (the
        // streaming pipeline itself is covered by the core host suite).
        const seen: string[][] = [];
        (component as any)._host.streamTokens = vi.fn(async (_id: string, tokens: AsyncIterable<string>) => {
            const got: string[] = [];
            for await (const t of tokens) got.push(t);
            seen.push(got);
        });

        async function* gen() { yield 'a'; yield 'b'; }
        await component.injectTokenStream('m1', gen());       // cross-wrapper contract
        await component.injectTokenStream('m1', of('c', 'd')); // Angular-idiomatic

        expect(seen).toEqual([['a', 'b'], ['c', 'd']]);
    });

    // ─── Regression: Bug 1 — path-change must re-populate re-created bubbles ─
    //
    // When the user navigates back to a branch with descendants (e.g. a2 →
    // a2r → back to a2 which has u3, a3 below), Angular's @for trackBy:id
    // destroys the bubbles that left the path and creates fresh DOM elements
    // for those that re-entered. Those new bubbles are EMPTY: only the
    // [attr.content] binding propagates synchronously; segments must be
    // re-injected via setSegments().
    it('repopulates re-created bubbles after a aparte-path-changed event (segments restored)', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const initial: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'q1', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: 'r1', timestamp: 2 },
        ];
        (fixture.componentRef as any).setInput('messages', initial);
        fixture.detectChanges();
        await fixture.whenStable();

        // Sanity: both bubbles rendered, a1 has content.
        const before = fixture.nativeElement.querySelectorAll('aparte-chat-bubble') as NodeListOf<HTMLElement>;
        expect(before.length).toBe(2);
        expect((before[1] as any).getContent?.() ?? before[1].getAttribute('content')).toContain('r1');

        // Simulate a path-changed event from the viewport: a1 is replaced by
        // a "branch-restored" message a1bis with rich segments. Angular's
        // @for will create a NEW <aparte-chat-bubble> for a1bis (different id).
        const a1bis: AparteMessage = {
            id: 'a1bis',
            role: 'assistant',
            content: '',
            segments: [
                { id: 's1', type: 'text', content: 'restored segment content' } as any,
            ],
            timestamp: 3,
        };
        const newPath: AparteMessage[] = [initial[0], a1bis];
        const viewportEl: HTMLElement = fixture.nativeElement.querySelector('aparte-chat-viewport');
        viewportEl.dispatchEvent(new CustomEvent('aparte-path-changed', {
            bubbles: true,
            composed: true,
            detail: {
                messages: newPath,
                siblings: newPath.map((m) => ({ id: m.id, count: 1, index: 0 })),
            },
        }));

        // Wait for: signal update → @for re-render → bubbleRefs.changes → syncBubbles
        fixture.detectChanges();
        await fixture.whenStable();
        // Allow the deferred effect (setTimeout 0) to flush.
        await new Promise(r => setTimeout(r, 10));
        fixture.detectChanges();
        await fixture.whenStable();

        const after = fixture.nativeElement.querySelectorAll('aparte-chat-bubble') as NodeListOf<HTMLElement>;
        expect(after.length).toBe(2);
        const a1bisBubble = after[1] as any;
        // The bubble for a1bis is a NEW DOM element. setSegments must have
        // been called on it so the rich content is visible to the user.
        expect(a1bisBubble.getSegments?.().length).toBe(1);
        expect(a1bisBubble.getSegments?.()[0].id).toBe('s1');
    });

    // ─── Regression: 2nd-turn user message must remain visible ──────────────
    //
    // If at any point during streaming the wrapper emits a `messagesChange` built
    // from a stale signal (i.e. without u2), the parent overwrites its own array,
    // u2 IS LOST, and the bubble disappears on the next render.
    it('keeps the 2nd user message visible across the optimistic-append + parent-push race', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;

        // Initial state after the first turn completed.
        const u1: AparteMessage = { id: 'u1', role: 'user', content: 'q1', timestamp: 1 };
        const a1: AparteMessage = { id: 'a1', role: 'assistant', content: 'r1', timestamp: 2 };
        (fixture.componentRef as any).setInput('messages', [u1, a1]);
        fixture.detectChanges();
        await fixture.whenStable();

        // Track parent state and what gets pushed back via [messages].
        let parentMessages: AparteMessage[] = [u1, a1];
        component.messagesChange.subscribe((m: AparteMessage[]) => {
            parentMessages = m;
        });

        // Step 2: parent's onMessageSent (synchronous via messageSent.emit).
        const u2: AparteMessage = { id: 'u2', role: 'user', content: 'q2', timestamp: 3 };
        parentMessages = [...parentMessages, u2];

        // Step 3: AparteClient calls host.appendMessage with the placeholder,
        // BEFORE the parent push for u2 has propagated into the signal.
        const newAssistant: AparteMessage = {
            id: 'a2', role: 'assistant', content: '', status: 'pending', timestamp: 4,
        };
        component.appendMessage(newAssistant);

        // Step 4: parent's onMessageAppended now adds the assistant placeholder.
        parentMessages = [...parentMessages, newAssistant];

        // Step 5: CD pushes the parent array via [messages] to the wrapper.
        (fixture.componentRef as any).setInput('messages', parentMessages);
        fixture.detectChanges();
        await fixture.whenStable();

        // Step 6: streaming starts — first token arrives.
        component.updateLastMessage('Hello!', { append: true });
        fixture.detectChanges();
        await fixture.whenStable();

        // The wrapper's signal MUST contain u2.
        const finalMsgs = component.messages();
        expect(finalMsgs.map(m => m.id)).toEqual([u1.id, a1.id, u2.id, newAssistant.id]);
        expect(finalMsgs.find(m => m.id === u2.id)?.content).toBe('q2');
        // The streamed content must land on the assistant, not on u2.
        expect(finalMsgs.find(m => m.id === newAssistant.id)?.content).toBe('Hello!');
        // The parent must also still see u2 (no overwrite from a stale messagesChange).
        expect(parentMessages.map(m => m.id)).toEqual([u1.id, a1.id, u2.id, newAssistant.id]);
    });

    // ─── Regression: Bug 2 — appendMessage must update local signal sync ────
    //
    // Editing an old user message goes: truncate → appendMessage(newAssistant)
    // → stream into newAssistant. If appendMessage did NOT update the local
    // signal, streaming would land on the PREVIOUS last message and overwrite
    // the user's edited text.
    it('appendMessage updates the local signal synchronously (so updateLastMessage targets the new message)', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;

        const initial: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'edited question', timestamp: 1 },
        ];
        (fixture.componentRef as any).setInput('messages', initial);
        fixture.detectChanges();

        const newAssistant: AparteMessage = {
            id: 'a-new',
            role: 'assistant',
            content: '',
            status: 'pending',
            timestamp: 2,
        };
        component.appendMessage(newAssistant);

        // Without waiting for the parent to push back, stream a token.
        component.updateLastMessage('Hello!', { append: true });

        const msgs = component.messages();
        // The user message must NOT have been overwritten.
        expect(msgs[0].id).toBe('u1');
        expect(msgs[0].content).toBe('edited question');
        // The assistant message must hold the streamed token.
        expect(msgs[msgs.length - 1].id).toBe('a-new');
        expect(msgs[msgs.length - 1].content).toBe('Hello!');
    });

    // ─── Regression: orphan stream after conversation switch ────────────────
    //
    // Late SSE events for conv A must not mutate conv B's last message after a
    // switch. The host tracks the streaming id and refuses to mutate when
    // last.id !== streamingId.
    it('drops orphan stream events that arrive after a conversation switch (no overwrite of the new conv last message)', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges(); // run ngAfterViewInit so the listeners are bound

        // Conv A active with one user message + a streaming assistant placeholder.
        const userA: AparteMessage = { id: 'uA', role: 'user', content: 'q in A', timestamp: 1 };
        const assistantPendingA: AparteMessage = {
            id: 'aA-pending', role: 'assistant', content: '', status: 'pending', timestamp: 2,
        };
        (fixture.componentRef as any).setInput('messages', [userA]);
        component.appendMessage(assistantPendingA);

        // AparteClient announces the start of the assistant stream — this is the
        // event the host uses to lock the target id.
        host.dispatchEvent(new CustomEvent('aparte-message-start', {
            detail: { messageId: assistantPendingA.id, role: 'assistant' },
            bubbles: true,
        }));

        // First delta lands correctly on the assistant placeholder.
        component.updateLastMessage('partial-A', { append: true });
        expect(component.messages().find(m => m.id === 'aA-pending')?.content).toBe('partial-A');

        // ── Conversation switch to B.
        const userB: AparteMessage = { id: 'uB', role: 'user', content: 'q in B', timestamp: 10 };
        (fixture.componentRef as any).setInput('messages', [userB]);
        fixture.detectChanges();

        // ── Late SSE events for Conv A's stream keep arriving — dropped by the guard.
        component.updateLastMessage('late-A-token', { append: true });
        component.appendToSegment('non-existent-segment', 'late-A-segment');

        const msgs = component.messages();
        expect(msgs.length).toBe(1);
        expect(msgs[0].id).toBe('uB');
        // userB.content MUST be untouched.
        expect(msgs[0].content).toBe('q in B');
    });

    // ─── Regression: lazy-create echo must NOT clobber the optimistic pair ──
    //
    // When the controller lazily creates a conversation on first send, Angular CD
    // pushes the SAME id back via [conversationId]. Re-setting it would re-snapshot
    // the (still empty) manager and wipe the optimistic messages.
    it('@Input(conversationId) echo with the same id is a no-op (does not clobber optimistic messages)', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges(); // run ngAfterViewInit (creates the host + controller)

        // Simulate the controller's onConversationCreated path.
        const newId = 'new-conv-id';
        (component as any)._conversationId = newId;

        // Optimistic messages already present (user + assistant placeholder).
        const userMsg: AparteMessage = { id: 'u1', role: 'user', content: 'first', timestamp: 1 };
        const assistMsg: AparteMessage = { id: 'a1', role: 'assistant', content: '', status: 'pending', timestamp: 2 };
        component.appendMessage(userMsg);
        component.appendMessage(assistMsg);

        // Streaming has started — emulate the messagestart lifecycle event.
        const host = fixture.nativeElement as HTMLElement;
        host.dispatchEvent(new CustomEvent('aparte-message-start', {
            detail: { messageId: assistMsg.id, role: 'assistant' },
            bubbles: true,
        }));

        // Spy: setConversationId must NOT be called when the value didn't change.
        const spy = vi.spyOn((component as any)._host, 'setConversationId');

        // Now Angular CD pushes the SAME id back via @Input.
        (fixture.componentRef as any).setInput('conversationId', newId);

        expect(spy).not.toHaveBeenCalled();
        // Optimistic state intact.
        expect(component.messages().map(m => m.id)).toEqual(['u1', 'a1']);

        // First SSE delta arrives: streamingId is still set, last is assist.
        component.updateLastMessage('hello', { append: true });
        const final = component.messages();
        expect(final.find(m => m.id === 'u1')?.content).toBe('first');
        expect(final.find(m => m.id === 'a1')?.content).toBe('hello');
    });

    // ─── appendMessage forwards { historical } — the replay path from a consumer's own store ──
    //
    // The host had accepted the option all along (it is how a stored conversation loads),
    // and this component's `appendMessage(message)` dropped it on the way, so a restored
    // tool call came in as a live one — stamped, and spinning. Found by a consumer whose
    // history lives on its own server.
    it('appendMessage(message, { historical: true }) reaches the host with the option', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();

        const spy = vi.spyOn((component as any)._host, 'appendMessage');
        const restored: AparteMessage = {
            id: 'r1', role: 'assistant', timestamp: 1, status: 'completed',
            segments: [{
                id: 's1', type: 'tool_call', status: 'resolved', result: 'ok',
                toolCall: { id: 'c1', name: 'read_file', input: { path: 'a.md' } },
            }],
        };
        component.appendMessage(restored, { historical: true });

        expect(spy).toHaveBeenCalledWith(restored, { historical: true });
        // …and a live append still passes nothing, so the host keeps its default (live).
        component.appendMessage({ id: 'l1', role: 'user', content: 'hi', timestamp: 2 });
        expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'l1' }), undefined);
    });

    // ─── the bubble sync runs on EVERY list change, empty included ─────────────
    //
    // React (`useEffect` on the rendered list), Vue (`watch`) and Svelte (`$:`) all
    // re-sync unconditionally; Angular's effect was wrapped in `if (msgs.length > 0)`.
    // With the DEFAULT bubbles the divergence hides — `bubbleRefs.changes` fires when
    // `@for` destroys them and re-syncs anyway — so it is asserted through
    // `[bubbleTemplate]`, where the consumer renders its own elements, the `#bubble`
    // query never changes, and the effect is the only path left.
    it('re-syncs the bubbles when the list empties, even with a custom bubbleTemplate', async () => {
        const fixture = TestBed.createComponent(BubbleTemplateHost);
        fixture.componentInstance.messages = [{ id: '1', role: 'assistant', content: 'Hi', timestamp: 0 }];
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise((resolve) => requestAnimationFrame(resolve));

        const chat = fixture.debugElement.query(By.directive(AparteChatComponent)).componentInstance as AparteChatComponent;
        const syncBubbles = vi.spyOn((chat as any)._host, 'syncBubbles');

        fixture.componentInstance.messages = [];
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise((resolve) => requestAnimationFrame(resolve));

        expect(syncBubbles).toHaveBeenCalled();
    });

    // ─── class / style reach the SHELL, as they do on the other three ──────────
    //
    // React merges `className`/`style` onto `.aparte-chat-container`, Svelte merges
    // `class`/`style`, Vue gets there by attribute fallthrough. Angular's own host is
    // `<aparte-chat>`, one level ABOVE the div that carries `.aparte-chat-container`,
    // `[overlay-composer]` and `[data-aparte-empty]` — the three selectors core's
    // shell recipe keys on — so a consumer class landed where it could not override
    // shell geometry without a descendant selector.
    it('merges containerClass and containerStyle onto the .aparte-chat-container shell', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('containerClass', 'my-shell tall');
        (fixture.componentRef as any).setInput('containerStyle', 'border-radius: 12px');
        fixture.detectChanges();
        await fixture.whenStable();

        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('my-shell')).toBe(true);
        expect(box.classList.contains('tall')).toBe(true);
        // The recipe's own classes survive the merge — this is additive, not a replace.
        expect(box.classList.contains('aparte-chat-container')).toBe(true);
        expect(box.style.borderRadius).toBe('12px');
    });

    it('keeps the shell classes when no containerClass is given', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('centerWhenEmpty', true);
        fixture.detectChanges();
        await fixture.whenStable();

        const box = fixture.nativeElement.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container')).toBe(true);
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
    });

    // ─── clearMessages forwards its options — the "don't revoke" the caller meant ──
    //
    // The bridge was zero-arity, so an explicit `{ revokeAttachments: false }` arrived
    // as `undefined` and the viewport revoked anyway: every attachment still on screen
    // came back broken. TypeScript cannot see it (a 0-arg function is assignable to a
    // 1-optional-arg signature), so only a run can.
    it('clearMessages({ revokeAttachments: false }) keeps the attachments object URLs', async () => {
        const revoke = stubRevokeObjectURL();
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();

        component.appendMessage({
            id: 'att-1', role: 'user', content: 'look', timestamp: 1,
            attachments: [{ id: 'f1', name: 'a.png', type: 'image/png', url: 'blob:fake-url' }],
        });
        component.clearMessages({ revokeAttachments: false });

        expect(revoke).not.toHaveBeenCalled();
    });

    it('clearMessages() with no options still revokes (the documented default)', async () => {
        const revoke = stubRevokeObjectURL();
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();

        component.appendMessage({
            id: 'att-2', role: 'user', content: 'look', timestamp: 1,
            attachments: [{ id: 'f2', name: 'b.png', type: 'image/png', url: 'blob:fake-url-2' }],
        });
        component.clearMessages();

        expect(revoke).toHaveBeenCalledWith('blob:fake-url-2');
    });

    // The `config` boundary, asserted on React and Vue and on neither of the other
    // two: a per-instance config has to reach the elements INSIDE, which depends on
    // the host binding running after the children connect.
    it('forwards a per-instance config so components inside resolve it', async () => {
        const cfg = new AparteConfig();
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('config', cfg);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(resolveConfig(fixture.nativeElement as HTMLElement)).toBe(cfg);
    });

    it('resolves `aparteGlobalConfig` when no config input is passed', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(resolveConfig(fixture.nativeElement as HTMLElement)).toBe(aparteGlobalConfig);
    });

    // ── The two callbacks nothing asserted ───────────────────────────────
    //
    // `messageAppended` and `conversationCreated` were asserted by no test on any of
    // the four wrappers. The parity guard proves each is declared and dispatched;
    // only a test proves the payload that arrives is the one the JSDoc promises.

    it('emits messageAppended with the appended message, and not messagesChange', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();

        const appended: AparteMessage[] = [];
        const changed: AparteMessage[][] = [];
        component.messageAppended.subscribe((m: AparteMessage) => appended.push(m));
        component.messagesChange.subscribe((m: AparteMessage[]) => changed.push(m));

        component.appendMessage({ id: 'u1', role: 'user', content: 'hello', timestamp: 1 });

        expect(appended).toHaveLength(1);
        expect(appended[0]).toMatchObject({ id: 'u1', content: 'hello' });
        // The silence is the contract: echoing the local list back on an append would
        // overwrite the parent's authoritative one and drop the message it pushed in
        // the same tick — the race the "optimistic-append + parent-push" spec guards.
        expect(changed).toHaveLength(0);
    });

    it('emits conversationCreated on the first send once a manager is registered', async () => {
        const cfg = new AparteConfig();
        cfg.setConversationManager(await memoryManager());

        const fixture = TestBed.createComponent(AparteChatComponent);
        const component = fixture.componentInstance;
        // A signal input: set through the component ref, the way Angular sets any input from code.
        fixture.componentRef.setInput('config', cfg);
        fixture.detectChanges();
        await fixture.whenStable();

        const created: string[] = [];
        component.conversationCreated.subscribe((id: string) => created.push(id));

        (fixture.nativeElement as HTMLElement).querySelector('aparte-composer')!.dispatchEvent(
            new CustomEvent('aparte-send', {
                detail: { content: 'first message' },
                bubbles: true, composed: true,
            }),
        );

        // Creation is async (the adapter is): wait for the emission, not for a delay.
        await vi.waitFor(() => expect(created).toHaveLength(1));
        expect(typeof created[0]).toBe('string');
    });
});

describe('AparteChatComponent while a conversation is on its way', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [AparteChatComponent] }).compileComponents();
    });

    it('draws the wait, is not empty, and disables the composer while `loading`', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('centerWhenEmpty', true);
        (fixture.componentRef as any).setInput('loading', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const box = el.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
        expect(el.querySelector('aparte-chat-viewport')?.getAttribute('loading')).toBe('');
        expect(el.querySelector('.aparte-viewport-loading')).not.toBeNull();
        expect(el.querySelector('.aparte-viewport-loading-status')?.textContent?.trim()).toBe('Loading the conversation');
        expect(el.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);

        (fixture.componentRef as any).setInput('loading', false);
        fixture.detectChanges();
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        expect(el.querySelector('aparte-chat-viewport')?.hasAttribute('loading')).toBe(false);
        expect(el.querySelector('.aparte-viewport-loading')).toBeNull();
        expect(el.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(false);
    });

    it('says the wait and the typing line in the language the config switches to', () => {
        const config = new AparteConfig();
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('config', config);
        (fixture.componentRef as any).setInput('loading', true);
        fixture.detectChanges();
        config.setLocale({ ...config.getLocale(), loadingConversation: 'Chargement de la conversation', typing: 'Réflexion en cours' });
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.aparte-viewport-loading-status')?.textContent?.trim()).toBe('Chargement de la conversation');
        expect(el.querySelector('aparte-chat-status')?.getAttribute('text')).toBe('Réflexion en cours');
    });

    it('keeps a disabled the consumer set once the wait ends', () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        (fixture.componentRef as any).setInput('messages', []);
        (fixture.componentRef as any).setInput('disabled', true);
        (fixture.componentRef as any).setInput('loading', true);
        fixture.detectChanges();
        (fixture.componentRef as any).setInput('loading', false);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);
    });
});

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [disabled]="disabled" [overlayComposer]="overlay" [isTyping]="typing" typingText="Thinking" [submitOnEnter]="false" [typeToFocus]="typeToFocus" [stopKey]="stopKey" [editLastKey]="editLastKey" [elicitation]="false" />`,
})
class OptionsHostComponent {
    typeToFocus: 'chat' | 'page' | 'off' = 'page';
    stopKey: string | undefined = 'Escape';
    editLastKey: 'on' | 'off' = 'off';
    disabled = true;
    overlay = true;
    typing = true;
}

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat [loading]="true" />`,
})
class LoadingHostComponent {}

/** A parent that talks to the chat as soon as its own view is initialised — before any render hook. */
@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat />`,
})
class EagerParentComponent {
    readonly chat = viewChild.required(AparteChatComponent);
    ngAfterViewInit(): void {
        this.chat().appendMessage({ id: 'w1', role: 'assistant', content: 'Welcome', timestamp: 1 });
    }
}

describe('AparteChatComponent from a parent\'s ngAfterViewInit', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('takes an imperative call made in the parent\'s ngAfterViewInit', async () => {
        TestBed.configureTestingModule({ imports: [EagerParentComponent], providers: [provideZonelessChangeDetection()] });
        const fixture = TestBed.createComponent(EagerParentComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.componentInstance.chat().getMessages().map((m) => m.id)).toEqual(['w1']);
    });
});

describe('AparteChatComponent in a client-only render', () => {
    afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

    it('connects the viewport once, though the host binding adds defer-hydration after it connected', async () => {
        // The template's elements connect in the creation pass; the host binding then sets
        // defer-hydration, and [attr.loading] is written under it. Releasing must not connect
        // the viewport a second time: it would leave a second aparte-reset listener behind.
        const add = vi.spyOn(window, 'addEventListener');
        TestBed.configureTestingModule({ imports: [LoadingHostComponent], providers: [provideZonelessChangeDetection()] });
        const fixture = TestBed.createComponent(LoadingHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(add.mock.calls.filter(([type]) => type === 'aparte-reset')).toHaveLength(1);
        const remove = vi.spyOn(window, 'removeEventListener');
        // A root view's destroy leaves its nodes in the page: take them out, as a route change does.
        const root = fixture.nativeElement as HTMLElement;
        fixture.destroy();
        root.remove();
        // The viewport tears down a microtask later, in case a framework only moved it.
        await Promise.resolve();
        await Promise.resolve();
        expect(remove.mock.calls.filter(([type]) => type === 'aparte-reset')).toHaveLength(1);
    });
});

describe('AparteChatComponent inputs reach the DOM', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('disabled, overlayComposer, isTyping, typingText, submitOnEnter and elicitation each land on their element', async () => {
        TestBed.configureTestingModule({ imports: [OptionsHostComponent], providers: [provideZonelessChangeDetection()] });
        const fixture = TestBed.createComponent(OptionsHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        const composer = el.querySelector('aparte-composer')!;
        expect(composer.hasAttribute('disabled')).toBe(true);
        expect(composer.getAttribute('submit-on-enter')).toBe('false');
        expect(composer.getAttribute('type-to-focus')).toBe('page');
        expect(composer.getAttribute('stop-key')).toBe('Escape');
        expect(composer.getAttribute('edit-last-key')).toBe('off');
        expect(el.querySelector('.aparte-chat-container')!.hasAttribute('overlay-composer')).toBe(true);
        const status = el.querySelector('aparte-chat-status')!;
        expect(status.hasAttribute('visible')).toBe(true);
        expect(status.getAttribute('text')).toBe('Thinking');
        expect(el.querySelector('aparte-elicitation')).toBeNull();

        fixture.componentInstance.disabled = false;
        fixture.componentInstance.overlay = false;
        fixture.componentInstance.typing = false;
        fixture.componentInstance.typeToFocus = 'chat';
        fixture.componentInstance.stopKey = undefined;
        fixture.componentInstance.editLastKey = 'on';
        fixture.changeDetectorRef.markForCheck();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(composer.hasAttribute('disabled')).toBe(false);
        expect(composer.hasAttribute('type-to-focus'), 'the default writes nothing').toBe(false);
        expect(composer.hasAttribute('stop-key'), 'no stop key by default').toBe(false);
        expect(composer.hasAttribute('edit-last-key'), 'ArrowUp on by default').toBe(false);
        expect(el.querySelector('.aparte-chat-container')!.hasAttribute('overlay-composer')).toBe(false);
    });
});

// Angular 21 made zoneless the default for a new app. Nothing here may depend on zone.js
// noticing a change: the chat's own writes have to schedule the render themselves.
describe('AparteChatComponent under zoneless change detection', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AparteChatComponent],
            providers: [provideZonelessChangeDetection()],
        }).compileComponents();
    });

    it('draws a message the chat appends, with no zone to notice it', async () => {
        const fixture = TestBed.createComponent(AparteChatComponent);
        await fixture.whenStable();

        fixture.componentInstance.appendMessage({ id: 'z1', role: 'user', content: 'hi', timestamp: 1 });
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelectorAll('aparte-chat-bubble').length).toBe(1);
        expect(fixture.nativeElement.querySelector('aparte-chat-bubble')?.getAttribute('message-id')).toBe('z1');
    });

    it('two-way [(messages)] on a signal, in an OnPush parent: a list set later is drawn, and the chat writes back into it', async () => {
        const fixture = TestBed.createComponent(SignalTwoWayHost);
        await fixture.whenStable();
        const { messages, chat } = fixture.componentInstance;

        messages.set([{ id: 'l1', role: 'assistant', content: 'Loaded later', timestamp: 0 }]);
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('aparte-chat-bubble')?.getAttribute('content')).toBe('Loaded later');

        chat().updateMessage('l1', { content: 'Edited in the chat' });
        await fixture.whenStable();
        expect(messages()[0]?.content).toBe('Edited in the chat');
    });
});
