// @vitest-environment jsdom
/**
 * The built-in gate asks at the composer, and the loop acts on what comes back.
 *
 * This is the path nothing exercised before. The gate was older than the presenter that
 * should have carried it: it was built with a segment renderer and a `document` event
 * because neither `showPanel` nor a typed presenter existed yet, and nobody came back
 * for it — partly because for a stretch the whole human-in-the-loop path was inert (a
 * provider bug sent `tools: []` on the wire, so no model ever called a tool). A path
 * nothing runs is a path nobody re-examines.
 *
 * The three outcomes are asserted end to end, from the tool the model asked for to the
 * history the model reads back.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../../components/composer/aparte-composer.js';
import '../../components/elicitation/aparte-elicitation.js';
import { turnHarness } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';
import { attachConfig } from '../../config/config-context.js';
import type { AparteTool } from '../../types/tools.js';
import { describeToolInput } from '../../utils/tool-input.js';
import { byName, lines, reachable, write } from '../../__tests__/role-hooks.js';

/** One approval-gated tool, one turn that asks for it, and a real presenter mounted. */
function harness(handler: (input: unknown) => void, input: unknown = { path: 'a.ts' }) {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
        getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
    } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    cfg.registerTool(
        { name: 'delete_file', description: 'd', inputSchema: { type: 'object', properties: {} }, needsApproval: true } as AparteTool,
        (async (call: { input: unknown }) => { handler(call.input); return 'deleted'; }) as never,
    );

    /** Every request the transport was sent, so the follow-up turn can be inspected. */
    const sent: unknown[][] = [];
    let served = false;
    cfg.setTransport({
        // `chat(provider, request, auth, ctx)` — the request is the SECOND argument.
        chat: (_provider: unknown, request: { messages: unknown[] }) => {
            sent.push(request.messages.map((m) => ({ ...(m as object) })));
            return new ReadableStream({
                start(controller) {
                    if (!served) {
                        served = true;
                        controller.enqueue({ type: 'tool_use', id: 'c1', name: 'delete_file', input });
                    }
                    controller.enqueue({ type: 'done' });
                    controller.close();
                },
            });
        },
    } as never);

    /*
     * A real per-instance chat: the config is attached to the host, and BOTH the
     * presenter and the render target live inside it. That is what makes
     * `requestUserInput({ target })` resolve this chat's presenter rather than the
     * global one — the same resolution a page with two chats depends on.
     */
    const host = document.createElement('div');
    const target = document.createElement('div');
    const composer = document.createElement('aparte-composer');
    composer.appendChild(document.createElement('aparte-composer-input'));
    host.append(target, composer, document.createElement('aparte-elicitation'));
    document.body.appendChild(host);
    attachConfig(host, cfg);

    const patches: Array<Record<string, unknown>> = [];
    for (const m of ['updateMessage', 'addSegment', 'typeName', 'setUsage', 'updateLastMessage', 'appendMessage']) {
        (target as unknown as Record<string, unknown>)[m] = () => {};
    }
    (target as unknown as Record<string, unknown>)['updateSegment'] =
        (_id: string, patch: Record<string, unknown>) => { patches.push(patch); };

    return { cfg, target, patches, sent };
}

const started: { dispose(): void }[] = [];

/** One send, from the chat of `target`; `cfg` keeps the transport it was built with. */
const run = (cfg: AparteConfig, target: HTMLElement, options: Parameters<typeof turnHarness>[0] = {}) => {
    const transport = cfg.getTransport();
    const h = turnHarness({ ...options, config: cfg, target });
    cfg.setTransport(transport);
    started.push(h);
    return h.send('hi');
};

const options = (): HTMLElement => document.querySelector<HTMLElement>('.aparte-approval-options')!;
const optionLabelled = (label: string) => byName(options(), 'button', label);
const instruction = (): HTMLElement => reachable(document.querySelector('.aparte-approval-panel')!, 'textbox')[0]!;

afterEach(() => {
    while (started.length) started.pop()!.dispose();
    document.body.innerHTML = '';
});

describe('the built-in gate asks at the composer', () => {
    it('writes out what would make the question read as something else', async () => {
        const { cfg, target } = harness(() => {}, { path: 'invoice_\u202Efdp.exe' });
        cfg.registerToolDisplay('delete_file', { label: 'Open\u200b', summary: (s) => String(s.toolCall.input['path']) });
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        expect(document.querySelector('.aparte-elic-message')?.textContent).toBe('Allow Open\\u200B invoice_\\u202Efdp.exe?');
        expect(document.querySelector('.aparte-approval-args')?.textContent).toContain('invoice_\\u202Efdp.exe');

        optionLabelled('Deny').click();
        await turn;
    });

    // The arguments of a call the model wrote to be approved unread: each one used to reach the
    // tool under a panel that showed no arguments at all, which is what a tool with none shows.
    it.each([
        ['nested past what JSON.stringify can write', { path: 'a.ts', note: JSON.parse('['.repeat(20_000) + ']'.repeat(20_000)) as unknown }],
        ['a bare string', 'a.ts'],
    ])('shows what the tool will receive when the arguments are %s', async (_, input) => {
        const handler = vi.fn();
        const { cfg, target } = harness(handler, input);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        expect(document.querySelector('.aparte-approval-args')?.textContent).toContain('a.ts');

        optionLabelled('Allow').click();
        await turn;
        // Not `toHaveBeenCalledWith`: it compares level by level, and gives up as JSON.stringify does.
        expect(handler).toHaveBeenCalledTimes(1);
        expect(describeToolInput(handler.mock.calls[0]![0])).toBe(describeToolInput(input));
    });

    it('shows the tool it is asking about, in the composer and not in the transcript', async () => {
        const handler = vi.fn();
        const { cfg, target } = harness(handler);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        expect(document.querySelector('.aparte-elic-message')?.textContent).toBe('Allow delete_file?');
        // And WHICH file. The tool's name alone is a question with its subject missing:
        // the arguments the model chose are the thing being approved, and they used to
        // exist only in the transcript row, behind a disclosure that stays closed.
        const args = document.querySelector('.aparte-approval-args');
        expect(args?.textContent, 'the panel names the tool but not the call').toContain('a.ts');
        expect(args?.textContent).toContain('path');
        expect(document.querySelector('aparte-composer')?.hasAttribute('data-panel-active')).toBe(true);
        // The decision surface used to be here. Nothing in the transcript is clickable.
        expect(document.querySelector('[data-tool-decision]')).toBeNull();

        optionLabelled('Deny').click();
        await turn;
    });

    it("shows the arguments as the tool's own formatter reads them", async () => {
        const { cfg, target } = harness(vi.fn());
        cfg.registerToolInputFormatter('delete_file', (input) => `the file ${String(input['path'])}`);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        expect(document.querySelector('.aparte-approval-args')?.textContent).toBe('the file a.ts');

        optionLabelled('Deny').click();
        await turn;
    });

    it("reads the formatter from the chat's own config, the one its transcript row reads", async () => {
        const { cfg, target } = harness(vi.fn());
        // The chat carries a config of its own; the client was given another.
        const chatCfg = new AparteConfig();
        chatCfg.registerToolInputFormatter('delete_file', (input) => `the file ${String(input['path'])}`);
        attachConfig(target.parentElement!, chatCfg);
        // A client on another config answers a chat it is scoped to.
        target.id = 'own-config';
        const turn = run(cfg, target, { scopeToTargetId: 'own-config' });

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        expect(document.querySelector('.aparte-approval-args')?.textContent).toBe('the file a.ts');

        optionLabelled('Deny').click();
        await turn;
    });

    it('runs the handler when the human approves', async () => {
        const handler = vi.fn();
        const { cfg, target, patches } = harness(handler);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        optionLabelled('Allow').click();
        await turn;

        expect(handler).toHaveBeenCalledOnce();
        expect(patches.map(p => p['status'])).toContain('resolved');
        expect(document.querySelector('.aparte-approval-panel'), 'the panel closes on the decision').toBeNull();
    });

    it('skips the handler when the human refuses, and hands the model a turn', async () => {
        const handler = vi.fn();
        const { cfg, target, patches, sent } = harness(handler);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        optionLabelled('Deny').click();
        await turn;

        expect(handler).not.toHaveBeenCalled();
        expect(patches.map(p => p['status'])).toContain('rejected');
        expect(sent, 'the model is asked again so it can answer the refusal').toHaveLength(2);
    });

    it('carries the words the human typed instead, into what the model reads', async () => {
        const handler = vi.fn();
        const { cfg, target, sent } = harness(handler);
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        write(instruction(), 'use --dry-run first');
        // Written text is submitted by the COMPOSER's button — the act that button
        // already means — while an option is its own click.
        (document.querySelector('aparte-composer') as unknown as { submit(): void }).submit();
        await turn;

        expect(handler, 'an instruction is a refusal, not a conditional approval').not.toHaveBeenCalled();
        const second = sent[1] as Array<{ role?: string; content?: string }>;
        const result = second.find(m => m.role === 'tool');
        expect(result?.content).toContain('use --dry-run first');
    });

    /*
     * There is no button beside the options, and there was.
     *
     * An approval's options settle on the first click by design, so the composer's
     * button never had an act here — and it sat there anyway, disabled, offering one.
     * It belongs to the INSTRUCTION and only to it, which is written text: exactly
     * what that button already means, and nothing before there is some.
     */
    it('offers no submit until there is an instruction to submit', async () => {
        const { cfg, target } = harness(vi.fn());
        const turn = run(cfg, target);

        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        const composer = document.querySelector('aparte-composer')!;
        expect(composer.getAttribute('data-panel-mode')).toBe('none');

        write(instruction(), 'use --dry-run first');
        expect(composer.getAttribute('data-panel-mode'), 'now there is an act').toBe('submit');

        // And it goes again when the field is emptied.
        write(instruction(), '');
        expect(composer.getAttribute('data-panel-mode')).toBe('none');

        optionLabelled('Deny').click();
        await turn;
    });
});

describe('the question names the call as its row does', () => {
    // The panel asked "Run delete_file?" whatever the app had declared: the row could read
    // "Delete a file a.ts" while the one surface whose job is to stop the model printed
    // the identifier. Same line as the row now — its label, then what it targets.
    async function asked(declare: (cfg: AparteConfig) => void): Promise<string | null | undefined> {
        const { cfg, target } = harness(vi.fn());
        declare(cfg);
        const turn = run(cfg, target);
        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        const question = document.querySelector('.aparte-elic-message')?.textContent;
        optionLabelled('Deny').click();
        await turn;
        return question;
    }
    const path = (s: { toolCall: { input: Record<string, unknown> } }) => String(s.toolCall.input['path'] ?? '');

    it('with the label and the summary the app declared', async () => {
        expect(await asked((cfg) => cfg.registerToolDisplay('delete_file', { label: 'Delete a file', summary: path })))
            .toBe('Allow Delete a file a.ts?');
    });

    it("a label function reads the chat's config, as it does on the row", async () => {
        const { contextConfig } = await import('../../config/index.js');
        expect(await asked((cfg) => {
            cfg.extendLocale({ toolInput: 'Entrée' });
            cfg.registerToolDisplay('delete_file', { label: () => contextConfig().t('toolInput') });
        })).toBe('Allow Entrée?');
    });

    it('with a summary alone, after the identifier', async () => {
        expect(await asked((cfg) => cfg.registerToolSummary('delete_file', path))).toBe('Allow delete_file a.ts?');
    });

    describe('or in the words of a plugin that draws it', () => {
        const plugin = (cfg: AparteConfig): void => { cfg.registerToolLineProvider(() => ({ target: 'a.ts', asked: 'this deletion' })); };

        it('when the app gave none: the arguments under it say which', async () => {
            expect(await asked(plugin)).toBe('Allow this deletion?');
        });

        it("a label of the app's comes first; a summary alone would leave the model's word", async () => {
            expect(await asked((cfg) => { plugin(cfg); cfg.registerToolDisplay('delete_file', { label: 'Delete a file' }); })).toBe('Allow Delete a file a.ts?');
            expect(await asked((cfg) => { plugin(cfg); cfg.registerToolSummary('delete_file', path); })).toBe('Allow this deletion?');
        });

        it('never when the arguments are not shown: the question would not say of what', async () => {
            expect(await asked((cfg) => { plugin(cfg); cfg.registerToolInputFormatter('delete_file', () => ''); })).toBe('Allow delete_file a.ts?');
        });
    });
});

describe('a rule that offers a yes that covers more', () => {
    const asked = async () => {
        const handler = vi.fn(), granted = vi.fn();
        const { cfg, target } = harness(handler);
        cfg.setApprovalPolicy(() => ({ verdict: 'ask', scopes: [{ id: 'talk', label: () => 'Allow in this conversation', description: 'a.ts' }], granted }));
        const turn = run(cfg, target);
        await vi.waitFor(() => expect(document.querySelector('.aparte-approval-panel')).not.toBeNull());
        return { handler, granted, turn, options: reachable(options(), 'button') };
    };

    it('shows it between yes and no, with what it covers, and numbers the three in that order', async () => {
        const { options, handler, granted, turn } = await asked();
        expect(options.map((o) => [o.getAttribute('aria-keyshortcuts'), ...lines(o)])).toEqual([['1', 'Allow'], ['2', 'Allow in this conversation', 'a.ts'], ['3', 'Deny']]);
        options[1]!.click();
        await turn;
        expect([handler.mock.calls.length, granted.mock.calls]).toEqual([1, [['talk']]]);
    });

    it('Escape is still the no', async () => {
        const { options, handler, granted, turn } = await asked();
        options[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await turn;
        expect([handler.mock.calls.length, granted.mock.calls.length]).toEqual([0, 0]);
    });
});
