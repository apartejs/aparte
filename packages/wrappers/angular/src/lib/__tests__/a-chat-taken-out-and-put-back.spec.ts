/**
 * A router that keeps its views (`RouteReuseStrategy`), or an app that detaches one: Angular takes the chat
 * out of the page to put it back. And the id of the conversation a component is given by an input, which has
 * no value yet when a field asks for it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '@angular/compiler';
import { Component, TemplateRef, ViewContainerRef, input, provideExperimentalZonelessChangeDetection, viewChild, type ViewRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AparteClient, registerAllComponents } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { injectChatSession } from '../chat-session';
import { said, sessionBench } from './a-session-bench';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); });
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void };
let w: ReturnType<typeof sessionBench>, open = '';

@Component({ standalone: true, imports: [AparteChatComponent], template: `<ng-container #slot /><ng-template #tpl><aparte-chat [config]="config" /></ng-template>` })
class Kept {
    readonly config = w.config;
    readonly slot = viewChild.required('slot', { read: ViewContainerRef });
    readonly tpl = viewChild.required<TemplateRef<unknown>>('tpl');
}

async function world(): Promise<void> {
    w = sessionBench();
    await w.manager.init();
    w.config.setConversationManager(w.manager);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
}

it('detached during a reply and put back: Enter sends, and the thread is whole', async () => {
    await world();
    const client = new AparteClient({ config: w.config });
    client.start();
    const page = TestBed.createComponent(Kept);
    document.body.append(page.nativeElement as HTMLElement);
    undo.push(() => client.stop(), () => page.destroy());
    await page.whenStable();
    const { slot, tpl } = page.componentInstance;
    slot().createEmbeddedView(tpl());
    await page.whenStable();
    await wait();
    const chat = (page.nativeElement as HTMLElement).querySelector<HTMLElement>('aparte-chat')!;
    const composer = chat.querySelector<Composer>('aparte-composer')!;
    composer.setValue('q1');
    composer.submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(1));
    w.replies[0]!.say('half');
    await wait();
    const view = slot().detach(0) as ViewRef;
    await wait();
    w.replies[0]!.say(' whole');
    w.replies[0]!.end();
    await wait();
    slot().insert(view);
    await page.whenStable();
    await wait();
    expect(chat.querySelector('aparte-composer-send button')?.getAttribute('aria-label')).toBe('Send');
    composer.setValue('q2');
    composer.submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(2));
    w.replies[1]!.end();
    await wait();
    expect(w.manager.conversations[0]!.messages.slice(0, 3).map(said)).toEqual(['q1', 'half whole', 'q2']);
});

@Component({ selector: 'app-conversation', standalone: true, imports: [AparteChatComponent], template: `<aparte-chat [session]="session" />` })
class Conversation {
    readonly id = input.required<string>();
    readonly session = injectChatSession({ config: w.config, conversation: { manager: w.manager, id: () => this.id() } });
}
@Component({ standalone: true, imports: [Conversation], template: `@for (id of [open]; track id) { <app-conversation [id]="id" /> }` })
class ByInput { readonly open = open; }

it('a conversation whose id comes by an input of the component opens', async () => {
    await world();
    const { id } = await w.manager.createNew('c1');
    await w.manager.addMessage(id, { id: 'm', role: 'user', content: 'start c1', timestamp: 1 });
    open = id;
    const page = TestBed.createComponent(ByInput);
    document.body.append(page.nativeElement as HTMLElement);
    undo.push(() => page.destroy());
    await page.whenStable();
    await vi.waitFor(() => expect([...(page.nativeElement as HTMLElement).querySelectorAll('aparte-chat-bubble')].map((b) => b.textContent)).toEqual([expect.stringContaining('start c1')]));
});
