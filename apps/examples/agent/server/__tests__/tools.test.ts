/**
 * The agent's three tools, on a real folder and with real commands: what a person is shown, what the
 * model reads, and what is refused.
 */
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AparteToolResult } from '@aparte/core';
import { agentTools } from '../tools.js';

let folder: string;
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'aparte-agent-')); });
// Windows lets go of a folder a moment after the process that was in it is gone.
afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** Call a tool as the loop does; `written` is what it wrote while it ran. */
async function call(name: string, input: Record<string, unknown>, signal = new AbortController().signal): Promise<AparteToolResult & { written: string }> {
    let written = '';
    const { handler } = agentTools(folder).find(({ tool }) => tool.name === name)!;
    const result = await handler({ id: 'c1', name, input }, signal, { run: { output: (text: string) => { written += text; } } } as never);
    return { ...(result as AparteToolResult), written };
}
const node = (code: string): string => `node -e "${code}"`;

describe('run_command', () => {
    it('writes as the command does, in the folder, and says how it ended', async () => {
        const run = await call('run_command', { command: node("console.log(process.cwd()); console.error('and this')") });
        expect(run.written).toContain('aparte-agent-');
        expect(run.written).toContain('and this');
        expect(run.isError).toBe(false);
        expect(run.structuredContent).toEqual({ output: run.written, exitCode: 0 });
        expect(run.content).toMatch(/^exit 0\n/);
    });

    it('is a failure the model reads when the command fails, or does not exist', async () => {
        const failed = await call('run_command', { command: node("console.log('no'); process.exit(3)") });
        expect(failed).toMatchObject({ isError: true, structuredContent: { exitCode: 3 } });
        expect(failed.content).toContain('exit 3');
        expect((await call('run_command', { command: 'no-such-command-here' })).isError).toBe(true);
    });

    const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
    /** A script of the folder, whose child writes its number in `pid` and goes on for ever. */
    const parent = (how: string): Promise<void> => writeFile(join(folder, 'parent.cjs'), `
        const child = require('node:child_process').spawn(process.execPath, ['-e', 'require("fs").writeFileSync("pid", String(process.pid)); setInterval(() => {}, 1000)'], ${how});
        ${how.includes('detached') ? 'child.unref(); setTimeout(() => process.exit(0), 800);' : ''}`);
    const childOf = async (): Promise<number> => {
        await expect.poll(() => readFile(join(folder, 'pid'), 'utf8').catch(() => ''), { timeout: 8000 }).not.toBe('');
        return Number(await readFile(join(folder, 'pid'), 'utf8'));
    };

    it('is killed with what it started when the reply is stopped', async () => {
        await parent('{ stdio: "inherit" }');
        const stop = new AbortController();
        const run = call('run_command', { command: 'node parent.cjs' }, stop.signal);
        const child = await childOf();
        expect(alive(child)).toBe(true);
        stop.abort();
        await expect(run).resolves.toMatchObject({ isError: true });
        await expect.poll(() => alive(child), { timeout: 8000 }).toBe(false);
    }, 20_000);

    it('answers when it ends, whatever it left running behind it', async () => {
        await parent('{ detached: true, stdio: "inherit", windowsHide: true }');
        const run = await call('run_command', { command: 'node parent.cjs' });
        const child = await childOf();
        expect(alive(child)).toBe(true);
        process.kill(child);
        expect(run).toMatchObject({ isError: false, structuredContent: { exitCode: 0 } });
    }, 20_000);

    it('hands the command neither the key of the model nor the secret of the server, however they are written', async () => {
        const kept = { Model_Api_Key: 'sk-mine', AGENT_SECRET: 's'.repeat(32), PLAIN_THING: 'seen' };
        Object.assign(process.env, kept);
        const run = await call('run_command', { command: node('console.log(JSON.stringify(process.env))') });
        for (const name of Object.keys(kept)) delete process.env[name];
        expect(run.written).toContain('seen');
        expect(run.written).not.toContain('sk-mine');
        expect(run.written).not.toContain('s'.repeat(32));
    });

    it('gives the model the end of a long output, without its colours', async () => {
        const run = await call('run_command', { command: node("console.log('\\u001b[31m' + 'x'.repeat(20000) + 'END\\u001b[0m')") });
        expect(run.content.length).toBeLessThan(9000);
        expect(run.content).toContain('xEND');
        expect(run.content).not.toContain('\u001b');
    });
});

describe('the files', () => {
    it('are read and written in the folder, the change shown beside the answer', async () => {
        await writeFile(join(folder, 'a.txt'), 'one\ntwo\n');
        expect((await call('read_file', { path: 'a.txt' })).content).toBe('one\ntwo\n');
        const edit = await call('write_file', { path: 'a.txt', content: 'one\n2\n' });
        expect(edit.structuredContent).toEqual({ path: 'a.txt', before: 'one\ntwo\n', after: 'one\n2\n' });
        expect(await readFile(join(folder, 'a.txt'), 'utf8')).toBe('one\n2\n');
        expect((await call('write_file', { path: 'new/b.txt', content: 'b' })).structuredContent).toEqual({ path: 'new/b.txt', before: null, after: 'b' });
    });

    it('are never outside of it: not by the path, nor by a link', async () => {
        for (const path of ['../secret', join(tmpdir(), 'x')]) {
            expect(await call('read_file', { path }), path).toMatchObject({ isError: true });
            expect(await call('write_file', { path, content: 'x' }), path).toMatchObject({ isError: true });
        }
        // Windows makes a link of a folder without asking for a right, as a junction.
        await symlink(tmpdir(), join(folder, 'out'), 'junction');
        expect(await call('read_file', { path: 'out/x' })).toMatchObject({ isError: true, content: expect.stringContaining('outside') });
        // One that leads to nothing yet: writing through it would make the file there.
        const elsewhere = join(tmpdir(), `aparte-agent-${process.pid}-not-there`);
        await symlink(elsewhere, join(folder, 'gone'), 'junction');
        expect(await call('write_file', { path: 'gone', content: 'x' })).toMatchObject({ isError: true });
        await expect(stat(elsewhere)).rejects.toThrow();
        // A name that only looks like the way up.
        expect(await call('write_file', { path: '..notes', content: 'x' })).toMatchObject({ content: 'Wrote ..notes.' });
    });

    it('are refused at once on a disk or a machine that is not this folder, without asking it', async () => {
        const paths = process.platform === 'win32' ? ['Q:\\nope\\x', '\\\\127.0.0.1\\no-such-share\\x'] : ['/nope/x', '//127.0.0.1/share/x'];
        for (const path of paths) expect(await call('read_file', { path }), path).toMatchObject({ isError: true, content: expect.stringContaining('outside') });
    });

    it('say what is missing', async () => {
        expect(await call('read_file', { path: 'nope.txt' })).toMatchObject({ isError: true, content: expect.stringContaining('nope.txt') });
    });
});

it('asks a person before it writes or runs anything', () => {
    expect(agentTools(folder).filter(({ tool }) => tool.needsApproval).map(({ tool }) => tool.name)).toEqual(['write_file', 'run_command']);
});
