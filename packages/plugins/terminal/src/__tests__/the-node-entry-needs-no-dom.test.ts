// @vitest-environment node
/**
 * The DOM-free entry imports and works without a document.
 *
 * In Node, `@aparte/core` resolves to its own DOM-free barrel; this file points the import at
 * it (the package's test config aliases the browser one). `setupTerminal` registers there,
 * says what a command is, and draws nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import * as core from '@aparte/core';
import { plainOutput, setupTerminal } from '../index.node.js';

vi.mock('@aparte/core', async () => await import('../../../../core/src/index.node.js'));

describe('the node entry', () => {
    it('imports without a DOM, and sets up', () => {
        expect(typeof document).toBe('undefined');
        const config = new core.AparteConfig();
        const stop = setupTerminal({ tool: 'run_command' }, config);
        const segment = { id: 't', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'run_command', input: { command: 'ls' } }, result: 'src' } as core.AparteToolCallSegment;
        const line = config.getToolLineProviders()[0]!(segment)!;
        expect(line.target).toBe('ls');
        expect((line.details as (s: unknown) => unknown)(segment)).toBe('');
        stop();
        expect(config.getToolLineProviders()).toEqual([]);
        // What the model is given is read there too.
        expect(plainOutput('\u001b[32mok\u001b[0m\n')).toBe('ok');
    });
});
