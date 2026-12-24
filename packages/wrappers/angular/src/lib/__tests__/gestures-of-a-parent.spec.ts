/** The gestures of `gestures-of-a-parent.ts`, in Angular. */
import { it } from 'vitest';
import '@angular/compiler';
import { Component, computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { aCopyDuringTheNextReply, aLateCopyOfTheOneLeft, aListBuiltAtEachRender, aNewChatWhileOneIsRead, aNoticeAfterALateCopy, anotherListBeforeTheReply, oneListEach, theOpenOneClickedAgain, twoCuts, type Given, type Open } from './gestures-of-a-parent';

registerAllComponents();
let first: Given;
@Component({
    standalone: true, imports: [AparteChatComponent],
    template: `@for (at of [given().at]; track at) { <aparte-chat [config]="given().config" [conversationId]="given().id" [messages]="messages()" (messagesChange)="back($event)" /> }`,
})
class Host {
    readonly given = signal(first);
    readonly lists = signal<Record<string, AparteMessage[]>>({});
    readonly key = computed(() => (this.given().lists ? this.given().id ?? '' : ''));
    readonly list = computed(() => this.lists()[this.key()] ?? []);
    readonly messages = computed(() => (this.given().rows ? this.list().map((m) => ({ ...m })) : this.list()));
    keep(at: string, now: AparteMessage[]): void { this.lists.update((all) => ({ ...all, [at]: now })); }
    back(now: AparteMessage[]): void {
        const at = this.key();
        if (this.given().late === 0) { this.keep(at, now); return; }
        const copy = structuredClone(now);
        setTimeout(() => this.keep(at, copy), this.given().late);
    }
}
const open: Open = async (given) => {
    first = given;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const page = TestBed.createComponent(Host), root = page.nativeElement as HTMLElement;
    document.body.append(root);
    await page.whenStable();
    return {
        root, held: () => page.componentInstance.list(),
        give: (next) => { page.componentInstance.given.update((g) => ({ ...g, ...next })); return page.whenStable(); },
        write: (change) => { const host = page.componentInstance; host.keep(host.key(), change(host.list())); return page.whenStable(); },
        close: () => { page.destroy(); root.remove(); },
    };
};
it('a late copy of the conversation left (read at once)', () => aLateCopyOfTheOneLeft(open, false));
it('a late copy of the conversation left (its messages read as it opens)', () => aLateCopyOfTheOneLeft(open, true));
it('the open conversation clicked again keeps what is being typed', () => theOpenOneClickedAgain(open));
it('two replies cut, one after the other, are both marked in the list of the parent', () => twoCuts(open));
it('a list built at each render keeps a question asked meanwhile, and its reply', () => aListBuiltAtEachRender(open));
it('a new chat asked for while another conversation is read is empty for its parent too', () => aNewChatWhileOneIsRead(open));
it('a list per conversation, empty for the one just opened, does not empty it', () => oneListEach(open));
it('what the app adds after a late copy goes in the conversation on the screen', () => aNoticeAfterALateCopy(open));
it('another list is given before the reply begins: the question is not in it', () => anotherListBeforeTheReply(open));
it('a copy that comes back during the next reply takes nothing of it out', () => aCopyDuringTheNextReply(open));
