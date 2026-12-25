/**
 * The button that scrolls down is drawn by a component of the app, in a place core keeps after
 * the messages Angular draws. It stays the last child and the same one while they come and go, and
 * nothing of it is left once the chat has gone. React's suite of the same name says the same.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@angular/compiler';
import { Component, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { aparteGlobalConfig, registerAllComponents, type AparteMessage } from '@aparte/core';
import { mountedRoles, type RoleProps } from '@aparte/core/kit';
import { defineKit, type RoleView } from '../../../kit/src/index';
import { AparteChatComponent } from '../aparte-chat.component';

registerAllComponents();
const thread = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `Message ${i}`, timestamp: i }));

@Component({ selector: 'kit-button', standalone: true, template: `<button data-aparte-part="root" data-kit="button" [disabled]="props().disabled" (click)="props().onAct()">{{ props().label }}</button>` })
class KitButton implements RoleView<'button'> { readonly props = input.required<RoleProps<HTMLElement>['button']>(); }
@Component({ selector: 'app-page', standalone: true, imports: [AparteChatComponent], template: `<aparte-chat [messages]="messages()" />` })
class Page { readonly messages = signal(thread(30)); }

const settle = (ms = 20): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const viewport = (): Element => document.querySelector('aparte-chat-viewport')!;

const complaints: unknown[] = [];
beforeEach(() => {
    complaints.length = 0;
    for (const say of ['error', 'warn'] as const) vi.spyOn(console, say).mockImplementation((...args) => { complaints.push(args); });
    TestBed.configureTestingModule({ imports: [Page], providers: [provideZonelessChangeDetection()] });
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'angular', roles: { button: { component: KitButton } } }));
});
afterEach(() => { document.body.replaceChildren(); aparteGlobalConfig.setKit(null); vi.restoreAllMocks(); });

it('stays last, and the same, while the messages come and go; gone five times, it leaves nothing', { timeout: 30_000 }, async () => {
    for (let round = 0; round < 5; round++) {
        const page = TestBed.createComponent(Page);
        await page.whenStable();
        await settle();
        const place = viewport().lastElementChild!;
        const drawn = place.querySelector('[data-kit]');
        expect(place.className).toContain('aparte-scroll-btn');
        expect(drawn?.textContent).toBe('Scroll to bottom');
        for (const count of [50, 0, 30]) {
            page.componentInstance.messages.set(thread(count));
            await page.whenStable();
            await settle();
            expect(viewport().querySelectorAll(':scope > aparte-chat-bubble')).toHaveLength(count);
            expect(viewport().lastElementChild).toBe(place);
            expect(place.querySelector('[data-kit]')).toBe(drawn);
        }
        page.destroy();
        (page.nativeElement as HTMLElement).remove();
        await settle(150);
        expect(mountedRoles().stray).toEqual([]);
    }
    // Zone.js is loaded by the test runner, which Angular says once.
    expect(complaints.filter((said) => !String(said).includes('NG0914'))).toEqual([]);
});
