/** The gestures of `gestures-of-a-parent.ts`, in Angular. */
import { it } from 'vitest';
import '@angular/compiler';
import { Component, provideExperimentalZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { aLateCopyOfTheOneLeft, theOpenOneClickedAgain, twoCuts, type Given, type Open } from './gestures-of-a-parent';

registerAllComponents();
let first: Given;
@Component({
    standalone: true, imports: [AparteChatComponent],
    template: `@for (at of [given().at]; track at) { <aparte-chat [config]="given().config" [conversationId]="given().id" [messages]="list()" (messagesChange)="back($event)" /> }`,
})
class Host {
    readonly given = signal(first);
    readonly list = signal<AparteMessage[]>([]);
    back(now: AparteMessage[]): void {
        if (this.given().late === 0) { this.list.set(now); return; }
        const copy = structuredClone(now);
        setTimeout(() => this.list.set(copy), this.given().late);
    }
}
const open: Open = async (given) => {
    first = given;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
    const page = TestBed.createComponent(Host), root = page.nativeElement as HTMLElement;
    document.body.append(root);
    await page.whenStable();
    return {
        root, held: () => page.componentInstance.list(),
        give: (next) => { page.componentInstance.given.update((g) => ({ ...g, ...next })); return page.whenStable(); },
        close: () => { page.destroy(); root.remove(); },
    };
};
it('a late copy of the conversation left (read at once)', () => aLateCopyOfTheOneLeft(open, false));
it('a late copy of the conversation left (its messages read as it opens)', () => aLateCopyOfTheOneLeft(open, true));
it('the open conversation clicked again keeps what is being typed', () => theOpenOneClickedAgain(open));
it('two replies cut, one after the other, are both marked in the list of the parent', () => twoCuts(open));
