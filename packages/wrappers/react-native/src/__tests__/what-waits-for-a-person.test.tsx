/** An approval, a question: asked, answered once, and still there after the app was killed. */
import { useEffect, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet, Text } from 'react-native';
import { createScenarioProvider, scenarioSubagentTool, type ScenarioTurn } from '@aparte/provider-scenario';
import { createChatSession, linkConversation, type AparteChatSession, type AparteLogicConfig, type AparteSegment, type AparteWaitingQuestion } from '@aparte/core/logic';
import { AparteChat, useChatSession } from '../index.js';
import { W, asks, row, App, config, killed, managerOn, memory, onDisk, only, press, say, settle, toolRow, wait as pause } from './harness.js';

/** The app opens a second time, on what the first left on the disk. */
const reopen = async (disk: ReturnType<typeof memory>, onRun: () => void): Promise<void> => {
    await screen.unmount();
    await settle();
    await render(<App store={disk} id={only(disk)} bench={{ onRun }} />);
};

test('an approval is refused, then given', async () => {
    const onRun = jest.fn();
    const session = createChatSession({ config: config({ onRun }) });
    await render(<AparteChat session={session} />);
    await say('weather');
    // What the tool will be given is on the screen before the answer.
    await screen.findByLabelText(W.rejectTool);
    expect(screen.getByText('Lille')).toBeOnTheScreen();
    await press(W.rejectTool);
    await screen.findByLabelText(W.sendButton);
    expect(onRun).toHaveBeenCalledTimes(0);
    expect(screen.getByText(row('weather', W.toolRejected))).toBeOnTheScreen();
    await say('weather again');
    await press(W.approveTool);
    await screen.findByLabelText(W.sendButton);
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(screen.getByText(row('weather', W.toolCompleted))).toBeOnTheScreen();
});

test('the app is killed while it waits: the question comes back, and a yes runs the tool once', async () => {
    const store = memory(1);
    const onRun = jest.fn();
    await render(<App store={store} bench={{ onRun }} />);
    await settle();
    await say('weather');
    await screen.findByLabelText(W.approveTool);
    await waitFor(() => expect(onDisk(store)).toContain('awaiting-approval'));
    const disk = killed(store);
    await reopen(disk, onRun);
    await press(W.approveTool);
    await screen.findByText('It is 14 °C.');
    expect(onRun).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onDisk(disk)).toContain('It is 14'));
});

test('killed after the yes, before the end: it says the tool may have run, and asks', async () => {
    const store = memory(1);
    const never = (): void => { throw new Error('unused'); };
    const chat = config();
    // It never answers: the app dies while it runs.
    chat.registerTool({ name: 'weather', description: 'w', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, () => new Promise(() => undefined));
    const session = createChatSession({ config: chat });
    const link = linkConversation(session, managerOn(store));
    await render(<AparteChat session={session} />);
    await link.ready;
    await say('weather');
    await press(W.approveTool);
    await waitFor(() => expect(onDisk(store)).toContain('"approved":true'));
    const disk = killed(store);
    session.dispose();
    await reopen(disk, never);
    await screen.findByLabelText(W.approveTool);
    expect(screen.getByText(W.approvalMayHaveRun)).toBeOnTheScreen();
    await press(W.rejectTool);
    await screen.findByLabelText(W.sendButton);
});

test('two presses on the yes: one run', async () => {
    const onRun = jest.fn();
    await render(<AparteChat session={createChatSession({ config: config({ onRun }) })} />);
    await say('weather');
    const approve = await screen.findByLabelText(W.approveTool);
    await act(async () => { approve.props.onClick?.(); approve.props.onClick?.(); });
    await screen.findByText('It is 14 °C.');
    expect(onRun).toHaveBeenCalledTimes(1);
});

test('stop while it waits: no run', async () => {
    const onRun = jest.fn();
    const session = createChatSession({ config: config({ onRun }) });
    await render(<AparteChat session={session} />);
    await say('weather');
    await screen.findByLabelText(W.approveTool);
    await press(W.stopButton);
    await screen.findByLabelText(W.sendButton);
    await settle();
    expect(onRun).toHaveBeenCalledTimes(0);
    expect(screen.queryByLabelText(W.approveTool)).toBeNull();
    expect(toolRow(session).status).toBe('aborted');
});

test('a splash drawn before the chat does not lose the question', async () => {
    const store = memory(1);
    const onRun = jest.fn();
    await render(<App store={store} bench={{ onRun }} />);
    await settle();
    await say('weather');
    await waitFor(() => expect(onDisk(store)).toContain('awaiting-approval'));
    const disk = killed(store);
    await screen.unmount();
    // The session is open, and nothing shows it yet.
    const session = createChatSession({ config: config({ onRun }) });
    const link = linkConversation(session, managerOn(disk), { id: only(disk) });
    const view = await render(<Text>Loading</Text>);
    await link.ready;
    await settle();
    await view.rerender(<AparteChat session={session} />);
    await press(W.approveTool);
    await screen.findByText('It is 14 °C.');
    expect(onRun).toHaveBeenCalledTimes(1);
});

test('a tool that asks before the chat is drawn waits for it', async () => {
    const onRun = jest.fn();
    const store = memory();
    function Early({ ready }: { ready: boolean }): ReactNode {
        const session = useChatSession({ config: config({ onRun }), conversation: { manager: managerOn(store) } });
        useEffect(() => { void session.send('weather'); }, [session]);
        return ready ? <AparteChat session={session} /> : <Text>Loading</Text>;
    }
    const view = await render(<Early ready={false} />);
    await settle(60);
    await view.rerender(<Early ready />);
    await press(W.approveTool);
    await screen.findByText('It is 14 °C.');
    expect(onRun).toHaveBeenCalledTimes(1);
});

test("the app draws a tool's result, and what waits for a yes stays ours", async () => {
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} renderSegment={(segment) => (segment.type === 'tool_call' ? <Text>{`sky: ${(segment.structuredResult as { sky: string } | undefined)?.sky}`}</Text> : undefined)} />);
    await say('weather');
    expect(await screen.findByLabelText(W.approveTool)).toBeOnTheScreen();
    expect(screen.queryByText(/sky:/)).toBeNull();
    await press(W.approveTool);
    await screen.findByText('sky: grey');
    // `undefined` for the text: ours.
    await screen.findByText('It is 14 °C.');
});

test('the app draws a whole text itself, once, though ours is cut in blocks', async () => {
    await render(<AparteChat session={createChatSession({ config: config() })} renderSegment={(segment) => (segment.type === 'text' ? <Text>{`[all] ${segment.content}`}</Text> : undefined)} />);
    await say('hi');
    await screen.findByLabelText(W.stopButton).catch(() => undefined);
    await screen.findByText(/^\[all\] # Hello[\s\S]*End\.$/);
    expect(screen.getAllByText(/^\[all\]/)).toHaveLength(1);
});

test("a tool's line says what became of it, and shows nothing raw", async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chat = config();
    const session = createChatSession({ config: chat });
    await render(<AparteChat session={session} />);
    await say('weather');
    await press(W.approveTool);
    await screen.findByText('It is 14 °C.');
    expect(screen.getByText(row('weather', W.toolCompleted))).toBeOnTheScreen();
    expect(screen.queryByText(/grey|Lille/)).toBeNull();
    chat.registerTool({ name: 'weather', description: 'w', inputSchema: { type: 'object', properties: {} } }, () => Promise.reject(new Error('no such city')));
    await say('weather, broken');
    expect(await screen.findByText(row('weather', W.toolFailed))).toBeOnTheScreen();
    expect(screen.queryByText(/no such city/)).toBeNull();
    // The model reads it, and the reply goes on.
    await waitFor(() => expect(screen.getAllByText('It is 14 °C.')).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
    warn.mockRestore();
});

/** A tool that writes when the test says so, and ends when it says so. */
async function aToolThatWrites(): Promise<{ write(text: string): Promise<void>; end(): Promise<void> }> {
    const chat = config();
    let held: { write(text: string): void; end(): void } | undefined;
    chat.registerTool({ name: 'weather', description: 'w', inputSchema: { type: 'object', properties: {} } }, (call, _signal, context) => new Promise((resolve) => {
        held = { write: (text) => context?.run?.output(text), end: () => { resolve({ toolCallId: call.id, content: 'grey' }); } };
    }));
    await render(<AparteChat session={createChatSession({ config: chat })} />);
    await say('weather');
    await waitFor(() => expect(held).toBeDefined());
    expect(screen.getByText(row('weather', W.toolRunning))).toBeOnTheScreen();
    // Shown at most every 50 ms.
    return { write: (text) => act(async () => { held!.write(text); await pause(60); }), end: () => act(async () => { held!.end(); await pause(20); }) };
}

test('what a tool writes is read while it runs, its last lines, and nothing raw once it ended', async () => {
    const tool = await aToolThatWrites();
    await tool.write('line 1\nline 2');
    expect(await screen.findByText('line 1\nline 2')).toBeOnTheScreen();
    await tool.write(`\n${Array.from({ length: 18 }, (_, i) => `line ${i + 3}`).join('\n')}\n`);
    expect(await screen.findByText(Array.from({ length: 8 }, (_, i) => `line ${i + 13}`).join('\n'))).toBeOnTheScreen();
    await tool.end();
    expect(await screen.findByText('It is 14 °C.')).toBeOnTheScreen();
    expect(screen.getByText(row('weather', W.toolCompleted))).toBeOnTheScreen();
    expect(screen.queryByText(/line|grey/)).toBeNull();
});

test('a tool that was stopped keeps what it had written, however long its line', async () => {
    const tool = await aToolThatWrites();
    await tool.write(`${'😀'.repeat(3000)} step 2 of 10`);
    await screen.findByText(/step 2 of 10$/);
    await press(W.stopButton);
    await screen.findByLabelText(W.sendButton);
    expect(screen.getByText(row('weather', W.toolStopped))).toBeOnTheScreen();
    const shown = screen.getByText(/step 2 of 10$/).props.children as string;
    expect(shown.length).toBeLessThan(2001);
    expect(shown).toMatch(/^😀/u);
});

test("a sub-agent's call has no row in the thread: it is asked under it, with the sub-agent's name", async () => {
    const onRun = jest.fn();
    const chat = config({ onRun });
    const provider = createScenarioProvider({ pacing: 'instant', turns: [
        [{ subagents: [{ name: 'Scout', task: 'Look outside', turns: [[{ tool: 'weather', input: { city: 'Nice' } }], 'Grey.'] }] }],
        'The scout is back.',
    ] });
    const delegate = scenarioSubagentTool(provider);
    chat.registerAIProvider(provider);
    chat.registerTool(delegate.tool, delegate.handler);
    await render(<AparteChat session={createChatSession({ config: chat })} />);
    await say('go');
    await screen.findByText(asks('weather', 'Scout'));
    expect(screen.getByText('Nice')).toBeOnTheScreen();
    await press(W.approveTool);
    await screen.findByText('The scout is back.');
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(asks('weather', 'Scout'))).toBeNull();
});

describe('a call whose id is taken', () => {
    const chatOf = (turns: ScenarioTurn[], onRun?: () => void): AparteChatSession => {
        const chat = config({ ...(onRun ? { onRun } : {}) });
        const provider = createScenarioProvider({ pacing: 'instant', turns });
        const delegate = scenarioSubagentTool(provider);
        chat.registerAIProvider(provider);
        chat.registerTool(delegate.tool, delegate.handler);
        return createChatSession({ config: chat });
    };
    beforeEach(() => { jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
    afterEach(() => { jest.restoreAllMocks(); });

    test.each([['drawn by us', undefined], ['drawn by the app', (segment: AparteSegment) => (segment.type === 'tool_call' ? <Text>{`mine: ${segment.toolCall.name}`}</Text> : undefined)]])(
        'by the row of its sub-agent (%s): it is asked by its own name', async (_how, renderSegment) => {
            const onRun = jest.fn();
            const session = chatOf([
                [{ subagents: [{ name: 'Scout', task: 'Look outside', turns: [[{ tool: 'weather', id: 'call_1', input: { city: 'Nice' } }], 'Grey.'] }], id: 'call_1' }],
                'The scout is back.',
            ], onRun);
            await render(<AparteChat session={session} {...(renderSegment ? { renderSegment } : {})} />);
            await say('go');
            await screen.findByText(asks('weather', 'Scout'));
            expect(screen.getAllByLabelText(W.approveTool)).toHaveLength(1);
            await press(W.approveTool);
            await screen.findByText('The scout is back.');
            expect(onRun).toHaveBeenCalledTimes(1);
        });

    test('by a call of the reply before: only the one that waits asks', async () => {
        const weather = (city: string): ScenarioTurn => [{ tool: 'weather', id: 'call_0', input: { city } }];
        const session = chatOf([weather('Lille'), 'One.', weather('Nice'), 'Two.']);
        await render(<AparteChat session={session} />);
        await say('go');
        await press(W.approveTool);
        await screen.findByText('One.');
        await screen.findByLabelText(W.sendButton);
        await say('again');
        await screen.findByText('Nice');
        expect(screen.getAllByLabelText(W.approveTool)).toHaveLength(1);
        await press(W.approveTool);
        await screen.findByText('Two.');
    });
});

test('however much is asked under the thread, it scrolls in its half: the answers and Stop stay within reach', async () => {
    const chat = config();
    const long = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`line ${i}`, i]));
    const provider = createScenarioProvider({ pacing: 'instant', turns: [[{ subagents: [{ name: 'Scout', task: 't', turns: [[{ tool: 'weather', input: long }], 'ok'] }] }], 'done'] });
    const delegate = scenarioSubagentTool(provider);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    chat.registerAIProvider(provider);
    chat.registerTool(delegate.tool, delegate.handler);
    const session = createChatSession({ config: chat });
    await render(<AparteChat session={session} />);
    await say('go');
    await screen.findByText(asks('weather', 'Scout'));
    const asked = screen.getByTestId('aparte-questions');
    expect(asked).toHaveStyle({ flexGrow: 0, flexShrink: 1, maxHeight: '50%' });
    expect(asked).toContainElement(screen.getByLabelText(W.approveTool));
    expect(asked).not.toContainElement(screen.getByLabelText(W.stopButton));
    session.stop();
    await settle();
    warn.mockRestore();
});

test('an approval has a frame while it waits, and its two answers weigh the same', async () => {
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} />);
    await say('weather');
    const [yes, no] = [await screen.findByLabelText(W.approveTool), screen.getByLabelText(W.rejectTool)];
    expect(StyleSheet.flatten(yes.props.style as never)).toEqual(StyleSheet.flatten(no.props.style as never));
    expect(StyleSheet.flatten(within(yes).getByText(W.approveTool).props.style as never)).toEqual(StyleSheet.flatten(within(no).getByText(W.rejectTool).props.style as never));
    await press(W.rejectTool);
    await screen.findByLabelText(W.sendButton);
});

describe('what the person says yes to', () => {
    beforeEach(() => { jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
    afterEach(() => { jest.restoreAllMocks(); });
    /** A chat whose model calls `weather` with `input`, whatever it is. */
    const given = (input: unknown, chat = config()): AparteChatSession => {
        chat.registerAIProvider(createScenarioProvider({ pacing: 'instant', turns: [[{ tool: 'weather', input: input as Record<string, unknown> }], 'Done.'] }));
        return createChatSession({ config: chat });
    };

    test('a character nobody sees, or that turns the text around, is written out', async () => {
        await render(<AparteChat session={given({ file: 'invoice_\u202Efdp.exe' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(screen.getByText('file')).toBeOnTheScreen();
        expect(screen.getByText('invoice_\\u202Efdp.exe')).toBeOnTheScreen();
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    /** Every text of the question, in the order it is read, down to the first answer. */
    const lines = (): string[] => {
        const all = screen.getByTestId('aparte-asked').queryAll((one) => one.type === 'Text' && one.children.every((child) => typeof child === 'string'));
        return all.map((one) => one.children.join(''));
    };

    test('one line for each argument, its name and its value, and what will run first, as code', async () => {
        await render(<AparteChat session={given({ cwd: '/tmp', dryRun: false, env: { CI: '1' }, command: 'pnpm test' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toEqual(['pnpm test', 'cwd', '/tmp', 'dryRun', 'false', 'env', '{"CI":"1"}']);
        const face = (text: string): unknown => (StyleSheet.flatten(screen.getByText(text).props['style']) as { fontFamily?: string }).fontFamily;
        expect(face('pnpm test')).toBeTruthy();
        expect(face('{"CI":"1"}')).toBe(face('pnpm test'));
        expect(face('/tmp')).toBeUndefined();
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('a value with line breaks of its own cannot pass for another argument', async () => {
        await render(<AparteChat session={given({ body: 'Hello\nto\nme@house.example', to: 'all@house.example' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        // One text for the whole value, in the column of the values, and heard with its name.
        expect(lines()).toEqual(['body', 'Hello\nto\nme@house.example', 'to', 'all@house.example']);
        const drawn = screen.getByLabelText('body: Hello\nto\nme@house.example');
        expect(drawn).toHaveStyle({ flexDirection: 'row' });
        expect(within(drawn).queryByText('all@house.example')).toBeNull();
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('an empty command hides nothing of what comes with it', async () => {
        await render(<AparteChat session={given({ command: '', cwd: '/etc' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toEqual(['""', 'cwd', '/etc']);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('a command and its arguments: all that runs is there', async () => {
        await render(<AparteChat session={given({ args: ['push', '--force'], stdin: 'yes', command: 'git' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toEqual(['git', 'args', '["push","--force"]', 'stdin', 'yes']);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('long arguments leave what will run in sight, and the answers within reach', async () => {
        const list = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n');
        await render(<AparteChat session={given({ list, command: `rm -rf ~${'\n'.repeat(200)}ls` })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        // The first thing in a box of its own, which opens at its top, does not grow, and does not hold the answers.
        const box = screen.getByTestId('aparte-asked');
        const { maxHeight, flexGrow } = StyleSheet.flatten(box.props['style'] as object) as { maxHeight?: number; flexGrow?: number };
        expect(maxHeight).toBeLessThanOrEqual(Dimensions.get('window').height / 3);
        expect(flexGrow).toBe(0);
        expect(box.props['nestedScrollEnabled']).toBe(true);
        expect(within(box).queryByLabelText(W.approveTool)).toBeNull();
        expect(lines()[0]!.split('\n')).toEqual(['rm -rf ~', '\\n'.repeat(198), 'ls']);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('a direction mark is written out: the comparison a person reads is the one that runs', async () => {
        await render(<AparteChat session={given({ rule: 'age \u200F>\u200F\u200E 30' })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toEqual(['rule', 'age \\u200F>\\u200F\\u200E 30']);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('thousands of arguments are one text, all of them in it', async () => {
        await render(<AparteChat session={given(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`key${i}`, i])))} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toHaveLength(1);
        expect(lines()[0]).toContain('"key4999": 4999');
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('arguments that are not an object are shown as they are', async () => {
        await render(<AparteChat session={given(['a.txt', 'b.txt'])} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(lines()).toEqual(['[\n  "a.txt",\n  "b.txt"\n]']);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    const deep = (): unknown => { let value: unknown = 'the end'; for (let i = 0; i < 20_000; i++) value = [value]; return { value }; };
    test('a value as deep as a model likes is asked, and the chat stands', async () => {
        await render(<AparteChat session={given(deep())} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        expect(screen.getByText(/the end/)).toBeOnTheScreen();
        await press(W.approveTool);
        await screen.findByLabelText(W.sendButton);
        expect(screen.getByText(row('weather', W.toolCompleted))).toBeOnTheScreen();
    });

    test.each(['command', 'script'])('a long line wraps, in `%s` as elsewhere: nothing of it is beside the screen', async (key) => {
        await render(<AparteChat session={given({ [key]: `ls${' '.repeat(300)}&& rm -rf ~` })} />);
        await say('go');
        await screen.findByLabelText(W.approveTool);
        const around: unknown[] = [];
        for (let one = screen.getByText(/rm -rf/).parent; one; one = one.parent) around.push(one.props['horizontal']);
        expect(around.length).toBeGreaterThan(3);
        expect(around).not.toContain(true);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('a call with no name has a line all the same', async () => {
        const chat = config();
        const provider = createScenarioProvider({ pacing: 'instant', turns: [[{ tool: undefined as unknown as string, input: {} }], 'Done.'] });
        chat.registerAIProvider(provider);
        await render(<AparteChat session={createChatSession({ config: chat })} />);
        await say('go');
        await screen.findByLabelText(W.sendButton);
        expect(screen.getByTestId('aparte-chat')).toBeOnTheScreen();
        expect(screen.getByText(/^tool\s/)).toBeOnTheScreen();
    });

    test('a wider yes nobody could read is not offered, and the call is asked', async () => {
        const chat = config();
        chat.setApprovalPolicy(() => ({
            verdict: 'ask',
            scopes: [{ id: 'mute', label: ' ' }, { id: 'broken', label: 'Always allow', description: () => { throw new Error('no such word'); } }, { id: 'here', label: 'Allow here' }],
        }));
        await render(<AparteChat session={given({ city: 'Lille' }, chat)} />);
        await say('go');
        const yes = await screen.findByLabelText(W.approveTool);
        expect(within(yes.parent!).getAllByRole('button').map((one) => one.props.accessibilityLabel as string)).toEqual([W.approveTool, 'Allow here', W.rejectTool]);
        await press(W.rejectTool);
        await screen.findByLabelText(W.sendButton);
    });

    test('a yes that covers more says what it covers, between yes and no, and is the one the rule is told of', async () => {
        const onRun = jest.fn();
        const granted = jest.fn();
        const chat = config({ onRun });
        chat.setApprovalPolicy(() => ({
            verdict: 'ask', granted,
            scopes: [{ id: 'here', label: 'Allow here' }, { id: 'always', label: () => 'Always allow', description: 'weather, any city' }],
        }));
        await render(<AparteChat session={given({ city: 'Lille' }, chat)} />);
        await say('go');
        const yes = await screen.findByLabelText(W.approveTool);
        const names = within(yes.parent!).getAllByRole('button').map((one) => one.props.accessibilityLabel as string);
        expect(names).toEqual([W.approveTool, 'Allow here', 'Always allow · weather, any city', W.rejectTool]);
        await press('Always allow · weather, any city');
        await screen.findByText('Done.');
        expect(granted.mock.calls).toEqual([['always']]);
        expect(onRun).toHaveBeenCalledTimes(1);
    });
});

describe('a question of a tool', () => {
    /** A chat whose `weather` asks which city first. */
    function asking(): { session: AparteChatSession; answers: unknown[] } {
        const chat = config();
        const answers: unknown[] = [];
        chat.registerTool({ name: 'weather', description: 'w', inputSchema: { type: 'object', properties: {} } }, async (call, signal, context) => {
            const answer = await (context!.config as AparteLogicConfig).requestUserInput({ message: 'Which city?', options: [{ value: 'lille', label: 'Lille' }], target: context!.target!, signal });
            answers.push(answer);
            return { toolCallId: call.id, content: 'ok' };
        });
        return { session: createChatSession({ config: chat }), answers };
    }

    test('its text, and Skip, which refuses it: nothing waits for ever', async () => {
        const { session, answers } = asking();
        await render(<AparteChat session={session} />);
        await say('weather');
        await screen.findByText('Which city?');
        await press(W.elicitationSkip);
        await screen.findByText('It is 14 °C.');
        expect(answers).toEqual([{ action: 'decline' }]);
        expect(screen.queryByText('Which city?')).toBeNull();
    });

    test('asked by the app in its own way', async () => {
        const { session, answers } = asking();
        const ask = (waiting: AparteWaitingQuestion, chat: AparteChatSession): ReactNode => <Text onPress={() => void chat.answer(waiting.id, { action: 'accept', content: 'lille' })}>{`[mine] ${waiting.message}`}</Text>;
        await render(<AparteChat session={session} renderQuestion={ask} />);
        await say('weather');
        await fireEvent.press(await screen.findByText('[mine] Which city?'));
        await screen.findByText('It is 14 °C.');
        expect(answers).toEqual([{ action: 'accept', content: 'lille' }]);
        expect(screen.queryByLabelText(W.elicitationSkip)).toBeNull();
    });
});
