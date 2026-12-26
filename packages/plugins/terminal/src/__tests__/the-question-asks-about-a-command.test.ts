/**
 * Before a command runs, the person is asked about « this command », and reads it under the question:
 * never about `run_command`, which is the model's word for it. With the words an app gave its tool, the
 * question keeps those.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AparteClient, aparteGlobalConfig, type AparteStreamEvent } from '@aparte/core';
import { setupTerminal } from '../index.js';

let client: AparteClient;
let input: Record<string, unknown>;
beforeEach(() => {
    input = { command: 'npm test' };
    const turns: AparteStreamEvent[][] = [[{ type: 'tool_use', id: 'c1', name: 'run_command', get input() { return input; } }]];
    aparteGlobalConfig.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    aparteGlobalConfig.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    aparteGlobalConfig.setTransport({
        chat: () => new ReadableStream({ start(out) { for (const event of [...(turns.shift() ?? []), { type: 'done' }]) out.enqueue(event); out.close(); } }),
    } as never);
    aparteGlobalConfig.registerTool({ name: 'run_command', description: 'Run.', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'ran' }));
    document.body.innerHTML = '<aparte-chat id="chat"></aparte-chat>';
    client = new AparteClient();
    client.start();
});
afterEach(() => { client.stop(); aparteGlobalConfig.reset(); document.body.innerHTML = ''; });

/** What a person reads when the model asks to run `npm test`: the question, then what is under it. */
async function asked(): Promise<string[]> {
    const chat = document.querySelector('#chat')!;
    chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'go', targetId: 'chat' } }));
    await expect.poll(() => chat.querySelector('.aparte-approval-panel')).not.toBeNull();
    return ['.aparte-elic-message', '.aparte-approval-args'].map((part) => chat.querySelector(part)?.textContent ?? '');
}

it('with setupTerminal, about this command, in the language of the chat', async () => {
    setupTerminal({ tool: 'run_command' });
    expect(await asked()).toEqual(['Allow this command?', 'npm test']);
    aparteGlobalConfig.extendLocale({ tag: 'fr-FR', approvalAsk: 'Autoriser {tool} ?' });
    expect(document.querySelector('.aparte-elic-message')?.textContent).toBe('Autoriser cette commande ?');
});

it('everything that runs is under the question, and on the line above it', async () => {
    setupTerminal({ tool: 'run_command' });
    input = { command: 'git', args: ['push', '--force'], stdin: 'yes' };
    expect(await asked()).toEqual(['Allow this command?', 'gitargs["push","--force"]stdinyes']);
    expect(document.querySelector('.aparte-tool-target')?.textContent).toBe('command: git\nargs: ["push","--force"]\nstdin: yes');
});

it('without it, by the name of the tool', async () => {
    expect(await asked()).toEqual(['Allow run_command?', 'npm test']);
});

it('in the words of the app when it named its tool', async () => {
    setupTerminal({ tool: 'run_command' });
    aparteGlobalConfig.registerToolDisplay('run_command', { label: 'the tests', summary: () => '' });
    expect(await asked()).toEqual(['Allow the tests npm test?', 'npm test']);
});
