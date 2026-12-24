/** A chat drawn by hand from its session: a line for each message, and only the one that grows is drawn again. */
import { expect, it, vi } from 'vitest';
import '@angular/compiler';
import { ChangeDetectionStrategy, Component, computed, input, OnInit, inject, Injector, provideExperimentalZonelessChangeDetection, runInInjectionContext, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createChatSession, type AparteChatSession, type AparteMessage } from '@aparte/core';
import { chatMessage, sessionSnapshot } from '../chat-session';
import { sessionBench } from './a-session-bench';

const drawn = { list: 0, lines: 0 };
let session: AparteChatSession;

@Component({ selector: 'app-line', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, template: `<p>{{ said() }}</p>` })
class Line implements OnInit {
    readonly id = input.required<string>();
    private readonly _injector = inject(Injector);
    private _message!: Signal<AparteMessage | undefined>;
    readonly said = computed(() => {
        drawn.lines += 1;
        const m = this._message();
        return m ? (m.segments ?? []).map((s) => ('content' in s ? String(s.content) : '')).join('') || String(m.content) : '';
    });
    ngOnInit(): void { this._message = runInInjectionContext(this._injector, () => chatMessage(session, () => this.id())); }
}

@Component({
    standalone: true, imports: [Line], changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<b>{{ now().status }}</b>
        @for (id of now().messageIds; track id) { <app-line [id]="id" /> }
        @if (now().messageIds.length) { <i><app-line [id]="now().messageIds[pinned()]!" /></i> }`,
})
class ByHand {
    private readonly _snapshot = sessionSnapshot(session);
    readonly now = computed(() => { drawn.list += 1; return this._snapshot(); });
    readonly pinned = signal(0);
}

it('each line follows its message, the list says what the session does, and nothing listens once it is gone', async () => {
    const bench = sessionBench();
    session = createChatSession({ config: bench.config });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideExperimentalZonelessChangeDetection()] });
    const page = TestBed.createComponent(ByHand);
    const root = page.nativeElement as HTMLElement;
    await page.whenStable();
    const lines = (): string[] => [...root.querySelectorAll('p')].filter((p) => !p.closest('i')).map((p) => p.textContent!.trim());
    const pinned = (): string => root.querySelector('i')!.textContent!.trim();
    expect(root.querySelector('b')!.textContent).toBe('idle');

    const turn = session.send('hello');
    await vi.waitFor(() => expect(bench.replies).toHaveLength(1));
    bench.replies[0]!.say('one ');
    await vi.waitFor(() => expect(lines()).toEqual(['hello', 'one']));
    const { list } = drawn;
    bench.replies[0]!.say('two');
    await vi.waitFor(() => expect(lines()[1]).toBe('one two'));
    expect(drawn.list).toBe(list);
    expect(pinned()).toBe('hello');
    page.componentInstance.pinned.set(1);
    await page.whenStable();
    await vi.waitFor(() => expect(pinned()).toBe('one two'));

    page.destroy();
    const { lines: before } = drawn;
    bench.replies[0]!.say(' three');
    bench.replies[0]!.end();
    await turn;
    expect(drawn.lines).toBe(before);
});
