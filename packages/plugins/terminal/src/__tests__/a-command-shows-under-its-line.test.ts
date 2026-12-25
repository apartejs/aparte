/**
 * `setupTerminal` puts a command and what it writes under the tool's line, in the reply.
 *
 * The line stays core's: its name, its states, the words the app gave it. What is behind it is one
 * block, the same element from the first character to the end, so what a person picked in it or where
 * they had scrolled stays. It is closed until they open it, unless the command failed.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { aparteGlobalConfig, type AparteToolCallSegment } from '@aparte/core';
import { setupTerminal } from '../setup.js';
import { call, chat, lines, live, output, reply, run, sized, type Viewport } from './harness.js';

const ESC = '\x1b';
const stops: Array<() => void> = [];
const setup = (...args: Parameters<typeof setupTerminal>): (() => void) => { const stop = setupTerminal(...args); stops.push(stop); return stop; };
afterEach(() => {
    while (stops.length) stops.pop()!();
    aparteGlobalConfig.reset();
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

const row = (at: Element = document.body): HTMLElement => at.querySelector<HTMLElement>('.aparte-segment-tool-call')!;
const line = (): string => row().querySelector('.aparte-tool-summary, .aparte-tool-line')!.textContent!.replace(/\s+/g, ' ').trim();
/** Move the call along as a turn does. */
const moved = (view: Viewport, segment: AparteToolCallSegment, updates: Partial<AparteToolCallSegment>): void => view.updateSegment('a1', segment.id, updates);

describe('under the line of its tool', () => {
    it('shows the command and what it wrote, in the reply', () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('pnpm test', { result: `${ESC}[32m✓${ESC}[0m 12 passed\n\nDone\n` })));
        expect(line()).toContain('pnpm test');
        expect(run().querySelector('.aparte-terminal-command')!.textContent).toBe('pnpm test');
        expect(lines(run())).toEqual(['✓ 12 passed', '', 'Done']);
        expect(run().querySelector('.aparte-terminal-green')!.textContent).toBe('✓');
        expect(row().tagName).toBe('DETAILS');
        expect((row() as HTMLDetailsElement).open).toBe(false);
    });

    it('draws nothing for another tool, nor for a call the map says ran no command', () => {
        setup({ tool: ['run_command', /^shell_/], map: (segment) => (segment.toolCall.name === 'shell_kill' ? null : { command: 'x', output: 'y' }) });
        const named = (name: string): AparteToolCallSegment => ({ ...call('x'), toolCall: { id: name, name, input: {} } });
        chat(reply('a1', named('read_file')), reply('a2', named('shell_kill')), reply('a3', named('shell_run')));
        expect([...document.querySelectorAll('.aparte-segment-tool-call')].map((r) => r.querySelector('.aparte-terminal-run') !== null)).toEqual([false, false, true]);
    });

    it('writes on as the command does, in the same element, down to its result', () => {
        setup({ tool: 'run_command' });
        const segment = call('pnpm build', { status: 'pending' });
        const view = live(reply('a1', segment));
        const first = run();
        expect(first.dataset['status']).toBe('running');
        moved(view, segment, { result: 'one\ntw' });
        const kept = output().firstElementChild;
        moved(view, segment, { result: 'one\ntwo\nthree' });
        expect(lines(run())).toEqual(['one', 'two', 'three']);
        expect(output().firstElementChild).toBe(kept);
        moved(view, segment, { status: 'resolved', result: 'one\ntwo\nthree\nfour' });
        expect(run()).toBe(first);
        expect(first.dataset['status']).toBe('done');
        expect(output().firstElementChild).toBe(kept);
        expect(lines(run())).toEqual(['one', 'two', 'three', 'four']);
    });

    it('keeps what was written when the tool then threw: the error comes after it', () => {
        setup({ tool: 'run_command' });
        const segment = call('make', { status: 'pending' });
        const view = live(reply('a1', segment));
        moved(view, segment, { result: 'compiled 40 files\nerror in a.ts\n' });
        moved(view, segment, { status: 'failed', result: 'socket closed' });
        expect(lines(run())).toEqual(['compiled 40 files', 'error in a.ts', 'socket closed']);
        // Said once, whatever is drawn again.
        aparteGlobalConfig.extendLocale({ tag: 'fr' });
        expect(lines(run())).toEqual(['compiled 40 files', 'error in a.ts', 'socket closed']);
        // A command that failed, and a tool that answers with all of it: that is the output.
        const other = call('make', { status: 'pending' });
        view.appendMessage({ ...reply('a2', other), status: 'streaming', isStreaming: true });
        view.updateSegment('a2', other.id, { result: 'one\n' });
        view.updateSegment('a2', other.id, { status: 'failed', result: 'exit 1\none\ntwo' });
        expect(lines([...document.querySelectorAll('.aparte-terminal-run')].at(-1)!)).toEqual(['exit 1', 'one', 'two']);
    });

    it('draws a line of ten thousand colours, all of its text and not all of its colours', () => {
        setup({ tool: 'run_command' });
        const text = Array.from({ length: 10_000 }, (_, i) => `${ESC}[3${1 + (i % 2)}m${i % 10}`).join('');
        chat(reply('a1', call('noise', { result: text })));
        expect(lines(run())).toEqual(['0123456789'.repeat(1000)]);
        // Each is an element: a line of noise must not weigh what a book does.
        expect(output().querySelectorAll('span').length).toBeLessThanOrEqual(1000);
    });

    it('says when a command wrote nothing, and not while it still may', () => {
        setup({ tool: 'run_command' });
        const segment = call('git add .', { status: 'pending' });
        const view = live(reply('a1', segment));
        expect(run().textContent).not.toContain('No output');
        moved(view, segment, { status: 'resolved', result: '' });
        expect(run().textContent).toContain('No output');
    });

    it('keeps to the command when it did not run: what the model was told is not what it wrote', () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('rm -rf /', { status: 'rejected', result: 'The user rejected this tool call.', refusal: { by: 'person' } })));
        expect(run().querySelector('.aparte-terminal-command')!.textContent).toBe('rm -rf /');
        expect(output().hidden).toBe(true);
        expect(run().textContent).not.toContain('rejected');
    });

    it('shows the folder it ran in, and a command of several lines whole', () => {
        setup({ tool: 'run_command' });
        const segment = call('cat <<EOF\nhello\nEOF');
        segment.toolCall.input['cwd'] = '~/spanwise';
        chat(reply('a1', segment));
        expect(run().querySelector('.aparte-terminal-cwd')!.textContent).toBe('~/spanwise');
        expect(run().querySelector('.aparte-terminal-command')!.textContent).toBe('cat <<EOF\nhello\nEOF');
    });
});

describe('open or closed', () => {
    const open = (): boolean => (row() as HTMLDetailsElement).open;

    it('is closed until the reader opens it, and opens itself on a command that failed', async () => {
        setup({ tool: 'run_command' });
        const segment = call('pnpm test', { status: 'pending' });
        const view = live(reply('a1', segment));
        moved(view, segment, { result: 'FAIL' });
        await Promise.resolve();
        expect(open()).toBe(false);
        moved(view, segment, { status: 'failed', result: 'FAIL src/parse.test.ts', structuredResult: { exitCode: 1 } });
        await Promise.resolve();
        expect(open()).toBe(true);
        expect(run().dataset['status']).toBe('failed');
        expect(line()).toContain('exit 1');
        // The reader closed it: it stays closed.
        (row() as HTMLDetailsElement).open = false;
        aparteGlobalConfig.extendLocale({ copy: 'Copier' });
        await Promise.resolve();
        expect(open()).toBe(false);
    });

    it('is a failure too when the tool answered and the command did not end on zero', async () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('false', { structuredResult: { output: '', exitCode: 2 } })), reply('a2', call('true', { structuredResult: { output: '', exitCode: 0 } })));
        await Promise.resolve();
        const rows = [...document.querySelectorAll<HTMLDetailsElement>('.aparte-segment-tool-call')];
        expect(rows.map((r) => r.open)).toEqual([true, false]);
        expect(rows[1]!.textContent).not.toContain('exit');
    });

    it('follows `open` when the app says it', async () => {
        const stop = setup({ tool: 'run_command', open: true });
        chat(reply('a1', call('ls')));
        await Promise.resolve();
        expect(open()).toBe(true);
        stop();
        document.body.replaceChildren();
        setup({ tool: 'run_command', open: false });
        chat(reply('a1', call('ls', { status: 'failed', result: 'no' })));
        await Promise.resolve();
        expect(open()).toBe(false);
    });
});

describe('what a person does in it', () => {
    it('follows the end, until they scroll up', () => {
        setup({ tool: 'run_command' });
        const segment = call('pnpm build', { status: 'pending', result: 'a' });
        const view = live(reply('a1', segment));
        const box = output();
        let text = 'a';
        sized(box, 100, () => 20 * lines(run()).length);
        const say = (more: string): void => { text += more; moved(view, segment, { result: text }); };
        say('\nb'.repeat(20));
        expect(box.scrollTop).toBe(20 * 21);
        box.scrollTop = 40;
        box.dispatchEvent(new Event('scroll'));
        say('\nc'.repeat(5));
        expect(box.scrollTop).toBe(40);
        // Back at the end: it follows again.
        box.scrollTop = 20 * 26 - 100;
        box.dispatchEvent(new Event('scroll'));
        say('\nd');
        expect(box.scrollTop).toBe(20 * 27);
    });

    it('copies all of it, as text, and says so', async () => {
        const written: string[] = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { written.push(t); return Promise.resolve(); } } });
        setup({ tool: 'run_command' });
        const text = Array.from({ length: 5100 }, (_, i) => `${ESC}[2m${i}${ESC}[0m`).join('\n');
        chat(reply('a1', call('seq 5100', { result: text })));
        expect(run().querySelector('.aparte-terminal-above')!.textContent).toBe('100 lines above');
        const copy = run().querySelector<HTMLButtonElement>('button')!;
        expect(copy.getAttribute('aria-label')).toBe('Copy');
        copy.click();
        await Promise.resolve();
        expect(written).toEqual([Array.from({ length: 5100 }, (_, i) => String(i)).join('\n')]);
        expect(copy.getAttribute('aria-label')).toBe('Copied!');
        // In the words the kit gives a button, whoever draws it.
        expect(copy.className).toContain('aparte-btn');
    });

    it('hears it by name, and is not read every line as it comes', () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('ls', { result: 'a' })));
        expect(output().getAttribute('role')).toBe('log');
        expect(output().getAttribute('aria-live')).toBe('off');
        expect(output().getAttribute('aria-label')).toBe('ls');
        expect(output().tabIndex).toBe(0);
    });
});

describe('a command is text from elsewhere', () => {
    it('is never markup, in its output, its line or its folder', () => {
        setup({ tool: 'run_command' });
        const bad = '<img src=x onerror=alert(1)>';
        const segment = call(bad, { result: `${bad}\n${ESC}]8;;javascript:alert(1)\x07here${ESC}]8;;\x07` });
        segment.toolCall.input['cwd'] = bad;
        chat(reply('a1', segment));
        expect(run().querySelector('img, a')).toBeNull();
        expect(lines(run())).toEqual([bad, 'here']);
        expect(run().querySelector('.aparte-terminal-command')!.textContent).toBe(bad);
        // No value of its own on an element: a class of ours, and nothing else.
        expect([...output().querySelectorAll(':scope > div, :scope > div *')].flatMap((el) => el.getAttributeNames()).filter((name) => name !== 'class')).toEqual([]);
    });

    it('writes out what turns it around, in the command as in the output', () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('rm \u202Efdp.exe', { result: 'removed \u202Efdp.exe' })));
        expect(run().querySelector('.aparte-terminal-command')!.textContent).toBe('rm \\u202Efdp.exe');
        expect(lines(run())).toEqual(['removed \\u202Efdp.exe']);
    });
});

describe('beside what the app says of its tool', () => {
    it('leaves it its words, its icon and its state, whether they were given before or after', () => {
        aparteGlobalConfig.registerToolDisplay('run_command', { label: 'Run', summary: () => 'the tests' });
        setup({ tool: 'run_command' });
        chat(reply('a1', call('pnpm test', { result: 'ok' })));
        expect(line()).toContain('Run the tests');
        aparteGlobalConfig.registerToolDisplay('run_command', { quiet: false });
        expect(run()).not.toBeNull();
        expect(line()).toContain('Done');
    });

    it.each(['run_command', /^run_/, '*'] as const)('is taken off %s, and the tool shows again what it showed before', (match) => {
        aparteGlobalConfig.registerToolDisplay(match, { details: true, icon: 'file', summary: () => 'mine' });
        const stop = setup({ tool: match });
        chat(reply('a1', call('pnpm test', { result: 'ok' })));
        expect(run()).not.toBeNull();
        expect(line()).toContain('mine');
        stop();
        stop();
        expect(aparteGlobalConfig.getToolDisplay('run_command')).toEqual({ details: true, icon: 'file', summary: expect.any(Function) });
        document.body.replaceChildren();
        chat(reply('a1', call('pnpm test', { result: 'ok' })));
        expect(run()).toBeNull();
        expect(row().querySelector('[data-part="output"]')).not.toBeNull();
    });

    it('is one of several: the last one set up answers first, and each is taken off alone', () => {
        const shown = (): string | undefined => {
            document.body.replaceChildren();
            chat(reply('a1', call('real', { result: 'ok' })));
            return run()?.querySelector('.aparte-terminal-command')?.textContent ?? undefined;
        };
        const named = (command: string) => () => ({ command, output: '' });
        const first = setup({ tool: 'run_command', map: named('first') });
        const second = setup({ tool: /^run_/, map: named('second') });
        expect(shown()).toBe('second');
        first();
        expect(shown()).toBe('second');
        second();
        expect(shown()).toBeUndefined();
        // One that says a call ran no command leaves it to the next.
        setup({ tool: '*' });
        setup({ tool: 'run_command', map: () => null });
        expect(shown()).toBe('real');
    });

    it('is gone with the config it was set on, once that is reset', () => {
        setup({ tool: 'run_command' });
        aparteGlobalConfig.reset();
        setup({ tool: 'bash' });
        chat(reply('a1', call('ls')));
        expect(run()).toBeNull();
    });

    it('draws nothing of a map that throws, and says so once', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        setup({ tool: 'run_command', map: () => { throw new Error('mine'); } });
        chat(reply('a1', call('a'), call('b')));
        expect(run()).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('speaks the language of the chat, and changes with it', () => {
        setup({ tool: 'run_command' });
        chat(reply('a1', call('git add .')));
        const block = run();
        aparteGlobalConfig.extendLocale({ tag: 'fr', copy: 'Copier' });
        expect(run()).toBe(block);
        expect(block.textContent).toContain('Aucune sortie');
    });
});
