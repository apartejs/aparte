/**
 * An Angular card that throws on an old result, in an application bootstrapped as an app is, with the arrangement of the docs (a
 * component that declares the template, beside `<aparte-chat>`): the chat and the page go on.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@angular/compiler';
import { type ApplicationRef, Component, ErrorHandler, provideExperimentalZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { aparteGlobalConfig, registerAllComponents, registerDefaultRenderers, type AparteMessage } from '@aparte/core';
import { AparteChatComponent } from '../aparte-chat.component';
import { AparteToolUIDirective } from '../aparte-tool-ui.directive';

registerAllComponents();

@Component({
    selector: 'app-weather-cards', standalone: true, imports: [AparteToolUIDirective],
    template: `<ng-template aparteToolUI="get_weather" let-tool><b class="weather">{{ $any(tool).structuredResult.temp }}</b></ng-template>`,
})
class WeatherCardsComponent {}

@Component({ selector: 'app-counter', standalone: true, template: `<i class="counter">{{ n() }}</i>` })
class CounterComponent { readonly n = count; }
const count = signal(0);

const list = signal<AparteMessage[]>([]);
@Component({
    selector: 'app-root', standalone: true, imports: [WeatherCardsComponent, AparteChatComponent, CounterComponent],
    template: `<h1>{{ title() }}</h1><app-weather-cards /><aparte-chat [messages]="messages()" (messagesChange)="messages.set($event)" /><app-counter />`,
})
class RootComponent { readonly title = title; readonly messages = list; }
@Component({
    selector: 'app-root', standalone: true, imports: [WeatherCardsComponent, AparteChatComponent, CounterComponent],
    template: `<h1>{{ title() }}</h1><aparte-chat [messages]="messages()" (messagesChange)="messages.set($event)" /><app-weather-cards /><app-counter />`,
})
class ChatFirstComponent { readonly title = title; readonly messages = list; }
const title = signal('My app');

const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const old = (structuredResult?: object): AparteMessage[] => [
    { id: 'u', role: 'user', content: 'the weather?', timestamp: 1 },
    { id: 'a', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [{ id: 'tool-c', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'get_weather', input: {} }, result: '12', ...(structuredResult ? { structuredResult } : {}) } as never] },
];

describe('an old result a card no longer reads, in an app', () => {
    let app: ApplicationRef | undefined;
    afterEach(() => { try { app?.destroy(); } catch { /* */ } aparteGlobalConfig.unregisterToolRenderer('get_weather'); document.body.replaceChildren(); vi.restoreAllMocks(); });

    for (const [where, root] of [['before the chat', RootComponent], ['after the chat', ChatFirstComponent]] as const) for (const [what, result] of [['a result it reads', { temp: 12 }], ['a result it no longer reads', undefined]] as const) it(`${what}, the template declared ${where}: the chat goes on, and so does the app`, async () => {
        registerDefaultRenderers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        count.set(0); title.set('My app'); list.set([]);
        const errors: string[] = [];
        document.body.append(document.createElement('app-root'));
        app = await bootstrapApplication(root, { providers: [provideExperimentalZonelessChangeDetection(), { provide: ErrorHandler, useValue: { handleError: (e: unknown) => { errors.push(String(e).slice(0, 90)); } } }] });
        await wait();
        const page = document.querySelector('app-root')!;
        // The person opens an old conversation.
        list.set(old(result));
        await wait(80);
        const first = errors.length;
        // They write, and are answered.
        list.update((l) => [...l, { id: 'u2', role: 'user', content: 'and tomorrow?', timestamp: 3 }, { id: 'a2', role: 'assistant', content: 'sunny tomorrow', timestamp: 4, status: 'completed' }]);
        title.set('Another title');
        count.set(7);
        await wait(80);
        const seen = {
            answer: page.querySelector('aparte-chat')!.textContent!.includes('sunny tomorrow'), title: page.querySelector('h1')!.textContent, counter: page.querySelector('.counter')!.textContent,
            left: page.querySelectorAll('app-weather-cards .weather').length, again: errors.length > first,
        };
        expect(seen).toEqual({ answer: true, title: 'Another title', counter: '7', left: 0, again: false });
    });
});
