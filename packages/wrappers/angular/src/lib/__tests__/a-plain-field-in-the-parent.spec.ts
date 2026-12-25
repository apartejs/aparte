/**
 * The recipe of the guides, `[messages]="messages" (messagesChange)="messages = $event"`, with a plain field and no signal. A
 * conversation already in memory opens as the view is made, or as the parent changes the id: the parent is told once its own
 * check is over, or Angular says NG0100 in development.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '@angular/compiler';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ErrorHandler, inject, provideZoneChangeDetection, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { registerAllComponents, type AparteConfig, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { said, slowBench } from './a-slow-store';

registerAllComponents();
afterEach(() => vi.restoreAllMocks());
let config: AparteConfig;
@Component({
    standalone: true, imports: [AparteChatComponent], changeDetection: ChangeDetectionStrategy.Default,
    template: `<aparte-chat [config]="config" [conversationId]="id" [messages]="messages" (messagesChange)="messages = $event" />`,
})
class Host {
    readonly changes = inject(ChangeDetectorRef);
    config = config;
    id = 'c1';
    messages: AparteMessage[] = [];
}
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

it.each([['with zone.js', false], ['with zone.js', true], ['without', false], ['without', true]] as const)('%s, messages read as the conversation opens: %s', async (zone, split) => {
    const errors: string[] = [], w = slowBench({ split });
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    config = w.config;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [zone === 'without' ? provideZonelessChangeDetection() : provideZoneChangeDetection(), { provide: ErrorHandler, useValue: { handleError: (e: unknown) => errors.push(String(e).slice(0, 90)) } }],
        rethrowApplicationErrors: false,
    });
    const page = TestBed.createComponent(Host), { componentInstance: parent } = page;
    document.body.append(page.nativeElement as HTMLElement);
    /** The whole page is checked, and checked again as in development. */
    const check = async (): Promise<string[]> => {
        if (zone !== 'without') { try { page.detectChanges(); } catch (e) { errors.push(String(e).slice(0, 90)); } }
        await page.whenStable();
        await wait();
        return parent.messages.map(said);
    };
    const first = await check();
    parent.id = 'c2';
    parent.changes.markForCheck();
    const second = await check();
    page.destroy();
    w.client.stop();
    expect({ errors, first, second }).toEqual({ errors: [], first: ['one', 'ONE'], second: ['two', 'TWO'] });
});
