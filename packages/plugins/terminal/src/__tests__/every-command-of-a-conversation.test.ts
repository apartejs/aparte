/**
 * `<aparte-terminal>` shows every command of the conversation on screen, one after the other: to
 * watch, with nothing to type.
 *
 * It reads the chat, and never keeps a copy: another conversation opened in that chat fills it with
 * its own commands, and one reloaded shows them again. Two replies may number their calls alike.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { aparteGlobalConfig, attachConfig, AparteConfig, createStreamAdapter, type AparteSegment, type AparteToolCallSegment } from '@aparte/core';
import '../aparte-terminal.js';
import type { AparteTerminal } from '../aparte-terminal.js';
import { setupTerminal } from '../setup.js';
import { call, chat, frame, lines, live, reply, sized, type Viewport } from './harness.js';

const stops: Array<() => void> = [];
afterEach(() => {
    while (stops.length) stops.pop()!();
    aparteGlobalConfig.reset();
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

const setup = (): void => { stops.push(setupTerminal({ tool: 'run_command' })); };
function pane(view: Viewport | null, attrs: Record<string, string> = { for: 'chat' }): AparteTerminal {
    if (view) view.id = 'chat';
    const el = document.createElement('aparte-terminal') as AparteTerminal;
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    document.body.append(el);
    return el;
}
const commands = (el: Element): string[] => [...el.querySelectorAll('.aparte-terminal-command')].map((c) => c.textContent ?? '');
const states = (el: Element): string[] => [...el.querySelectorAll<HTMLElement>('.aparte-terminal-run')].map((r) => r.dataset['status'] ?? '');

describe('the commands of a conversation', () => {
    it('are all there, in order, each with what it wrote and how it ended', () => {
        setup();
        const el = pane(chat(
            reply('a1', call('git status', { result: 'clean' }), { id: 'x', type: 'text', content: 'Now the tests.' }),
            reply('a2', call('pnpm test', { status: 'failed', result: 'FAIL', structuredResult: { exitCode: 1, output: 'FAIL' } }), call('sleep 9', { status: 'aborted', result: 'zz' })),
        ));
        expect(commands(el)).toEqual(['git status', 'pnpm test', 'sleep 9']);
        expect([...el.querySelectorAll('.aparte-terminal-run')].map((r) => lines(r).join())).toEqual(['clean', 'FAIL', 'zz']);
        expect(states(el)).toEqual(['done', 'failed', 'stopped']);
        expect([...el.querySelectorAll('.aparte-terminal-state')].map((s) => s.textContent)).toEqual(['', 'exit 1', 'Stopped']);
        expect(el.hasAttribute('data-empty')).toBe(false);
    });

    it('leave out what did not run, and what is no command', () => {
        setup();
        const el = pane(live(reply('a1',
            call('waits', { status: 'awaiting-approval' }), call('refused', { status: 'rejected' }), call('queued', { status: 'pending', queued: true }),
            { ...call('x'), toolCall: { id: 'r', name: 'read_file', input: { command: 'no' } } }, call('ls'),
        )));
        expect(commands(el)).toEqual(['ls']);
    });

    it('are told apart when two replies number their calls alike', () => {
        setup();
        const same = (command: string): AparteToolCallSegment => ({ ...call(command), id: 'tool-1', toolCall: { id: '1', name: 'run_command', input: { command } } });
        const el = pane(chat(reply('a1', same('first')), reply('a2', same('second'))));
        expect(commands(el)).toEqual(['first', 'second']);
    });

    it('count those of its sub-agents, under their name', () => {
        setup();
        const lane = { id: 'g1', name: 'Tester', status: 'done', segments: [call('pnpm test', { result: 'ok' })] };
        const deeper = { id: 'g2', name: 'Reader', status: 'done', segments: [{ id: 'own', type: 'subagent', subagent: lane } as unknown as AparteSegment, call('ls')] };
        const opened = { ...call('x'), toolCall: { id: 'd', name: 'delegate', input: {} }, subagent: deeper } as AparteToolCallSegment;
        const el = pane(chat(reply('a1', call('git status'), opened, call('git diff'))));
        expect(commands(el)).toEqual(['git status', 'pnpm test', 'ls', 'git diff']);
        expect([...el.querySelectorAll<HTMLElement>('.aparte-terminal-agent')].map((a) => a.textContent)).toEqual(['', 'Tester', 'Reader', '']);
    });

    it('do not run on for a sub-agent that is over: a page closed on it', () => {
        setup();
        const lane = (status: string, segmentStatus: string): AparteToolCallSegment => ({
            ...call('x'), status: segmentStatus, toolCall: { id: 'd', name: 'delegate', input: {} },
            subagent: { id: status, name: 'Tester', status, segments: [call('sleep 9', { status: 'pending', result: 'z' })] },
        }) as unknown as AparteToolCallSegment;
        const el = pane(live(reply('a1', lane('running', 'pending'), lane('running', 'aborted'), lane('stopped', 'pending'))));
        expect(states(el)).toEqual(['running', 'stopped', 'stopped']);
    });
});

describe('as they come', () => {
    it('writes with the turn, in the same element', async () => {
        setup();
        const view = live(reply('a1'));
        const el = pane(view);
        const emit = createStreamAdapter({ target: view as never, config: aparteGlobalConfig, messageId: 'a1' });
        emit({ type: 'tool-start', toolCallId: '1', name: 'run_command', input: { command: 'pnpm build' } });
        emit({ type: 'tool-output', toolCallId: '1', delta: 'one\n' });
        await frame();
        expect(commands(el)).toEqual(['pnpm build']);
        expect(states(el)).toEqual(['running']);
        const row = el.querySelector('.aparte-terminal-run');
        emit({ type: 'tool-output', toolCallId: '1', delta: 'two\n' });
        await frame();
        expect(lines(el)).toEqual(['one', 'two']);
        emit({ type: 'tool-resolved', toolCallId: '1', result: 'one\ntwo\nthree' });
        await frame();
        expect(el.querySelector('.aparte-terminal-run')).toBe(row);
        expect(states(el)).toEqual(['done']);
        expect(lines(el)).toEqual(['one', 'two', 'three']);
    });

    it('shows another conversation as soon as the chat does, and nothing of the one before', async () => {
        setup();
        const view = chat(reply('a1', call('git status', { result: 'clean' })));
        const el = pane(view);
        view.setMessages([reply('b1', call('ls', { result: 'src' }))]);
        await frame();
        expect(commands(el)).toEqual(['ls']);
        view.setMessages([]);
        await frame();
        expect(commands(el)).toEqual([]);
        expect(el.hasAttribute('data-empty')).toBe(true);
        expect(el.textContent).toContain('No commands yet');
    });

    it('follows its own end, until the reader scrolls up', async () => {
        setup();
        const segment = call('pnpm build', { status: 'pending', result: 'a' });
        const view = live(reply('a1', segment));
        const el = pane(view);
        sized(el, 100, () => 20 * lines(el).length);
        const emit = createStreamAdapter({ target: view as never, config: aparteGlobalConfig, messageId: 'a1' });
        const say = async (delta: string): Promise<void> => { emit({ type: 'tool-output', toolCallId: segment.toolCall.id, delta }); await frame(); };
        await say('a\n'.repeat(20));
        expect(el.scrollTop).toBe(400);
        el.scrollTop = 0;
        el.dispatchEvent(new Event('scroll'));
        await say('a\n'.repeat(30));
        expect(el.scrollTop).toBe(0);
    });

    it('brings one command into view, by its call, and scrolls nothing for one it does not have', () => {
        setup();
        const last = call('pnpm test', { result: 'ok' });
        const waits = call('rm -r dist', { status: 'awaiting-approval' });
        const el = pane(live(reply('a1', call('git status', { result: 'clean' }), last, waits)));
        const at = (box: Element, top: number): void => { vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ top } as DOMRect); };
        at(el, 100);
        at(el.querySelectorAll('.aparte-terminal-run')[1]!, 340);
        el.scrollTop = 20;
        expect(el.reveal(last.toolCall.id)).toBe(true);
        expect(el.scrollTop).toBe(260);
        expect(el.reveal(waits.toolCall.id)).toBe(false);
        expect(el.reveal('gone')).toBe(false);
        expect(el.scrollTop).toBe(260);
    });

    it('is still when nothing moved, in the very page it watches', async () => {
        setup();
        const view = chat();
        const el = pane(null, {});
        // The body as the chat: every change the pane makes in itself is one it hears.
        el.chat = document.body;
        for (const [when, change] of [['empty', () => {}], ['with a command', () => view.setMessages([reply('a1', call('ls', { result: 'src' }))])]] as const) {
            change();
            await frame();
            await frame();
            const seen: MutationRecord[] = [];
            const watch = new MutationObserver((records) => seen.push(...records));
            watch.observe(el, { childList: true, subtree: true, characterData: true, attributes: true });
            for (let i = 0; i < 4; i++) await frame();
            watch.disconnect();
            expect(seen.map((record) => record.type), when).toEqual([]);
        }
    });

    it('stops listening once it has left the page', async () => {
        setup();
        const view = chat(reply('a1', call('ls')));
        const el = pane(view);
        el.remove();
        view.setMessages([]);
        await frame();
        expect(commands(el)).toEqual(['ls']);
        document.body.append(el);
        expect(commands(el)).toEqual([]);
    });
});

describe('which chat', () => {
    it('is named by `for`, or given as `chat`: an element, or what reads its messages', () => {
        setup();
        const view = chat(reply('a1', call('ls')));
        const wrapper = document.createElement('div');
        view.replaceWith(wrapper);
        wrapper.append(view);
        const el = pane(null, {});
        expect(commands(el)).toEqual([]);
        // The element around the transcript, as `<aparte-chat>` is.
        el.chat = wrapper;
        expect(commands(el)).toEqual(['ls']);
        el.chat = { getMessages: () => [reply('b1', call('pwd'))] };
        expect(commands(el)).toEqual(['pwd']);
        el.chat = null;
        wrapper.id = 'other';
        el.setAttribute('for', 'other');
        expect(commands(el)).toEqual(['ls']);
    });

    it('is found when it comes later, and followed when another takes its place', async () => {
        setup();
        const el = pane(null, { for: 'late' });
        await frame();
        const view = chat(reply('a1', call('first')));
        view.id = 'late';
        await frame();
        await frame();
        expect(commands(el)).toEqual(['first']);
        view.setMessages([reply('a2', call('second'))]);
        await frame();
        expect(commands(el)).toEqual(['second']);
        // Another element under the same name, as a framework makes one of a new `key`.
        const other = chat(reply('b1', call('third')));
        view.remove();
        other.id = 'late';
        await frame();
        await frame();
        expect(commands(el)).toEqual(['third']);
        other.setMessages([reply('b2', call('fourth'))]);
        await frame();
        expect(commands(el)).toEqual(['fourth']);
        other.remove();
        await frame();
        await frame();
        expect(commands(el)).toEqual([]);
    });

    it('is the one beside it in a shadow root', () => {
        setup();
        const host = document.createElement('div');
        document.body.append(host);
        const root = host.attachShadow({ mode: 'open' });
        const view = chat(reply('a1', call('inside')));
        view.id = 'chat';
        const el = document.createElement('aparte-terminal') as AparteTerminal;
        el.setAttribute('for', 'chat');
        root.append(view, el);
        expect(commands(el)).toEqual(['inside']);
    });

    it('answers for the rows and the pane alike when two setups name the tool', () => {
        stops.push(setupTerminal({ tool: /^run_/, map: () => null }), setupTerminal({ tool: '*', map: ({ toolCall }) => ({ command: toolCall.name, output: '' }) }));
        const view = chat(reply('a1', call('x')));
        const el = pane(view);
        expect(commands(el)).toEqual(['run_command']);
        expect(commands(view)).toEqual(['run_command']);
    });

    it('reads the commands of the chat by the setup of that chat', () => {
        const own = new AparteConfig();
        stops.push(setupTerminal({ tool: 'bash' }, own));
        const box = document.createElement('div');
        document.body.append(box);
        const view = chat(reply('a1', { ...call('ls'), toolCall: { id: 'b', name: 'bash', input: { command: 'ls' } } }));
        box.append(view);
        const el = pane(view);
        expect(commands(el)).toEqual([]);
        attachConfig(box, own);
        el.refresh();
        expect(commands(el)).toEqual(['ls']);
    });
});

describe('for everybody', () => {
    it('has a name and a stop, and leaves the ones the page gave', () => {
        setup();
        const el = pane(chat(reply('a1', call('ls', { result: 'src' }))));
        expect(el.getAttribute('role')).toBe('region');
        expect(el.getAttribute('aria-label')).toBe('Commands');
        expect(el.tabIndex).toBe(0);
        // One thing scrolls: the pane, not each command in it.
        expect(el.querySelector('.aparte-terminal-output')!.hasAttribute('tabindex')).toBe(false);
        el.remove();
        const named = pane(null, { for: 'chat', 'aria-label': 'Terminal' });
        expect(named.getAttribute('aria-label')).toBe('Terminal');
        aparteGlobalConfig.extendLocale({ tag: 'fr' });
        expect(named.getAttribute('aria-label')).toBe('Terminal');
    });

    it('changes its words with the chat', () => {
        setup();
        const el = pane(chat());
        expect(el.textContent).toBe('No commands yet');
        aparteGlobalConfig.extendLocale({ tag: 'de' });
        expect(el.textContent).toBe('Noch keine Befehle');
        expect(el.getAttribute('aria-label')).toBe('Befehle');
    });
});
