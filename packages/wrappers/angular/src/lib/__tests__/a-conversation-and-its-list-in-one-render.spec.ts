/** A parent that changes `[conversationId]` and `[messages]` in one render: see the story it plays. */
import { it } from 'vitest';
import '@angular/compiler';
import { Component, provideExperimentalZonelessChangeDetection, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents } from '@aparte/core';
import type { AparteConfig, AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { aListPerConversation } from './a-list-per-conversation';

registerAllComponents();

@Component({
    standalone: true,
    imports: [AparteChatComponent],
    template: `<aparte-chat id="w" [config]="config()" [conversationId]="id()" [messages]="lists()[id() ?? ''] ?? none"
        (messagesChange)="keep($event)" (conversationCreated)="created($event)" />`,
})
class Page {
    readonly none: AparteMessage[] = [];
    readonly config = signal<AparteConfig | undefined>(undefined);
    readonly id = signal<string | null>(null);
    readonly lists = signal<Record<string, AparteMessage[]>>({});
    readonly chat = viewChild.required(AparteChatComponent);
    keep(m: AparteMessage[]): void { this.lists.update((l) => ({ ...l, [this.chat().getConversationId() ?? '']: m })); }
    created(to: string): void {
        this.lists.update((l) => ({ ...l, [to]: l[to] ?? l[''] ?? [], '': [] }));
        this.id.set(to);
    }
}

it('each conversation keeps its own messages', async () => {
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
    const page = TestBed.createComponent(Page);
    document.body.append(page.nativeElement as HTMLElement);
    await aListPerConversation(async (config) => {
        page.componentInstance.config.set(config);
        await page.whenStable();
        return {
            root: page.nativeElement as HTMLElement,
            chat: () => page.componentInstance.chat(),
            open: (id) => { page.componentInstance.id.set(id); return page.whenStable(); },
        };
    });
    page.destroy();
});
