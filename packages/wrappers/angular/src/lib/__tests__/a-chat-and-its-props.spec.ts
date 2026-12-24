/** A chat and its props in Angular: see the story each plays. */
import { it } from 'vitest';
import '@angular/compiler';
import { Component, Injector, OnInit, inject, input, provideExperimentalZonelessChangeDetection, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteChatSession, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { injectChatSession } from '../chat-session';
import {
    aChatThatLeftAsksNothing, anotherWorkspace, nothingWrongIsSaid, theParentsListOutlivesTheChat, theSessionGoesAndAConversationOpens,
    type ChatProps, type ChatsPage,
} from './a-chat-and-its-props';

registerAllComponents();
let told: ChatsPage['told'];

@Component({
    selector: 'app-one', standalone: true, imports: [AparteChatComponent],
    template: `<aparte-chat [id]="'chat-' + chat().key" [session]="own() ?? chat().session" [conversationId]="chat().conversationId ?? null" [config]="chat().config" (messagesChange)="tell($event)" />`,
})
class One implements OnInit {
    readonly chat = input.required<ChatProps>();
    readonly own = signal<AparteChatSession | undefined>(undefined);
    private readonly _injector = inject(Injector);
    ngOnInit(): void {
        const { makes: config } = this.chat();
        if (config) this.own.set(runInInjectionContext(this._injector, () => injectChatSession({ config })));
    }
    tell(list: AparteMessage[]): void { const { key } = this.chat(); told.set(key, [...(told.get(key) ?? []), list]); }
}

@Component({ standalone: true, imports: [One], template: `@for (chat of chats(); track chat.key) { <app-one [chat]="chat" /> }` })
class Page { readonly chats = signal<ChatProps[]>([]); }

async function open(first: ChatProps[]): Promise<ChatsPage> {
    told = new Map();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
    const page = TestBed.createComponent(Page);
    const root = page.nativeElement as HTMLElement;
    document.body.append(root);
    page.componentInstance.chats.set(first);
    await page.whenStable();
    return { root, told, show: (chats) => { page.componentInstance.chats.set(chats); return page.whenStable(); }, unmount: () => { page.destroy(); root.remove(); } };
}

it('the session goes: the conversation given with it, or all along, opens', () => theSessionGoesAndAConversationOpens(open));
it('another config and one of its conversations: it is shown', () => anotherWorkspace(open, false));
it('the same during a reply', () => anotherWorkspace(open, true));
it('the list its parent keeps says all that the chat did', () => theParentsListOutlivesTheChat(open));
it('a chat with its own config leaves no question behind', () => aChatThatLeftAsksNothing(open));
it('nothing wrong is said of props that change together', () => nothingWrongIsSaid(open));
