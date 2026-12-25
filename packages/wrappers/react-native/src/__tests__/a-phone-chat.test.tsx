/** The thread, a message and the message box. */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { FlatList, Text } from 'react-native';
import { APARTE_DEFAULT_LOCALE, createChatSession, type AparteChatSession, type AparteMessage } from '@aparte/core/logic';
import { AparteChat, type AparteMarkdownProps } from '../index.js';
import { W, config, press, say, settle, wait, type Bench } from './harness.js';

const open = async (bench?: Bench, initial?: readonly Partial<AparteMessage>[]): Promise<AparteChatSession> => {
    const session = createChatSession({ config: config(bench), ...(initial ? { initial: initial as AparteMessage[] } : {}) });
    await render(<AparteChat session={session} />);
    return session;
};

test('a reply is written, and its text is drawn', async () => {
    await open({ pacing: { chunk: 4, delay: 4 } });
    expect(screen.getByLabelText(W.sendButton)).toBeDisabled();
    await say('hi');
    await screen.findByLabelText(W.stopButton);
    expect(screen.queryByLabelText(W.sendButton)).toBeNull();
    await screen.findByText('End.');
    expect(screen.getByText('hi')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Hello' })).toBeOnTheScreen();
    expect(await screen.findByLabelText(W.sendButton)).toBeDisabled();
});

test('stop keeps what came and says so', async () => {
    const session = await open();
    await say('slow');
    await screen.findByText(/Start/);
    await press(W.stopButton);
    await screen.findByLabelText(W.sendButton);
    expect(screen.getByText(/Start/)).toBeOnTheScreen();
    expect(session.getMessages().at(-1)).toMatchObject({ interrupted: 'user' });
    expect(screen.getByText(W.toolStopped)).toBeOnTheScreen();
});

test('a failed reply is retried, and both versions can be read', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await open();
    await say('down');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(config().t('errorNoAnswer'));
    expect(screen.getByText(config().t('error'))).toBeOnTheScreen();
    expect(screen.queryByText(/10\.0\.0\.1/)).toBeNull();
    expect(screen.getByText('Half.')).toBeOnTheScreen();
    await press(W.retry);
    await screen.findByText('2/2');
    expect(screen.getByLabelText(W.nextResponse)).toBeDisabled();
    await press(W.previousResponse);
    await screen.findByText('1/2');
    expect(screen.getByText('Half.')).toBeOnTheScreen();
    warn.mockRestore();
});

test('a reply the phone cut can go on', async () => {
    const session = await open(undefined, [
        { id: 'q', role: 'user', content: 'hi', timestamp: 1 },
        { id: 'r', role: 'assistant', content: '', segments: [{ id: 's', type: 'text', content: 'Half a ' }], interrupted: 'page', timestamp: 2, status: 'completed' },
    ]);
    expect(screen.getByText(W.responseInterrupted)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(W.continueReply));
    await screen.findByText('End.');
    expect(session.getMessages()).toHaveLength(2);
    expect(screen.queryByText(W.responseInterrupted)).toBeNull();
});

test("a reply cut at the model's length says so", async () => {
    await open();
    await say('cut short');
    expect(await screen.findByText(W.responseCutOff)).toBeOnTheScreen();
});

test('a message that is refused stays in the box', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chat = config();
    chat.setModelConfig({ defaultProvider: undefined, defaultModel: undefined });
    chat.setRequireModelSelection(true);
    const session = createChatSession({ config: chat });
    await render(<AparteChat session={session} />);
    await say('a long message I typed');
    await settle();
    expect(session.getMessages()).toHaveLength(0);
    expect(screen.getByLabelText(W.inputPlaceholder)).toHaveDisplayValue('a long message I typed');
    expect(screen.getByLabelText(W.sendButton)).toBeEnabled();
    warn.mockRestore();
});

test('two presses before anything is drawn again send one message', async () => {
    const session = await open();
    await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), 'hello');
    const send = screen.getByLabelText(W.sendButton);
    await act(async () => { send.props.onClick(); send.props.onClick(); await wait(30); });
    await screen.findByText('End.');
    expect(session.getMessages().filter(({ role }) => role === 'user')).toHaveLength(1);
    expect(session.getSnapshot().queue).toHaveLength(0);
});

test('a last question with no reply, left by an app that died, can be asked again', async () => {
    const session = await open(undefined, [{ id: 'q', role: 'user', content: 'hi', timestamp: 1 }]);
    await press(W.retry);
    await screen.findByText('End.');
    expect(session.getMessages().map(({ role }) => role)).toEqual(['user', 'assistant']);
});

test('two sessions of one name keep each its own words', async () => {
    const [one, two] = [1, 2].map(() => createChatSession({ config: config(), id: 'main' })) as [AparteChatSession, AparteChatSession];
    const view = await render(<AparteChat session={one} />);
    await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), 'for the first');
    await view.rerender(<AparteChat session={two} />);
    expect(screen.getByLabelText(W.inputPlaceholder)).toHaveDisplayValue('');
});

test('sending goes back to the end, and so does the arrow', async () => {
    const toOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
    await open(undefined, Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, role: 'user' as const, content: `line ${i}`, timestamp: i })));
    const list = screen.getByTestId('aparte-thread');
    const scrollTo = (y: number): Promise<unknown> => fireEvent.scroll(list, { nativeEvent: { contentOffset: { y, x: 0 }, contentSize: { height: 2000, width: 300 }, layoutMeasurement: { height: 600, width: 300 } } });
    expect(screen.queryByLabelText(W.scrollToBottom)).toBeNull();
    await scrollTo(400);
    await press(W.scrollToBottom);
    expect(toOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(screen.queryByLabelText(W.scrollToBottom)).toBeNull();
    toOffset.mockClear();
    await scrollTo(400);
    await say('hi');
    expect(toOffset).toHaveBeenCalledWith({ offset: 0, animated: false });
    toOffset.mockRestore();
});

test('what is typed stays with its session', async () => {
    const [one, two] = [createChatSession({ config: config() }), createChatSession({ config: config() })];
    const view = await render(<AparteChat session={one} />);
    const field = (): ReturnType<typeof screen.getByLabelText> => screen.getByLabelText(W.inputPlaceholder);
    await fireEvent.changeText(field(), 'half a tho');
    await view.rerender(<AparteChat session={two} />);
    expect(field()).toHaveDisplayValue('');
    await view.rerender(<AparteChat session={one} />);
    expect(field()).toHaveDisplayValue('half a tho');
});

test('an empty thread shows what the app gave, and no list; a message takes its place', async () => {
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} empty={<Text>Ask away</Text>} placeholder="Your question" />);
    expect(screen.getByText('Ask away')).toBeOnTheScreen();
    expect(screen.queryByTestId('aparte-thread')).toBeNull();
    expect(screen.getByLabelText(W.inputPlaceholder)).toHaveProp('placeholder', 'Your question');
    await say('hi');
    await screen.findByText('End.');
    expect(screen.queryByText('Ask away')).toBeNull();
});

test('what the model thought is behind its line', async () => {
    await open();
    await say('think');
    await screen.findByText('Yes.');
    expect(screen.queryByText('Because of the wind.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: W.thought }));
    expect(screen.getByText('Because of the wind.')).toBeOnTheScreen();
});

test("the loop's own limit is said calmly, not as something that broke", async () => {
    await open(undefined, [{ id: 'r', role: 'assistant', timestamp: 1, status: 'error', segments: [{ id: 'e', type: 'error', code: 'MAX_TURNS_EXCEEDED', content: 'Stopped after 10 turns.' }] }]);
    expect(screen.getByText('Stopped after 10 turns.')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
});

test('a notice is a line, not a bubble; a part nobody draws shows the sentence its author wrote', async () => {
    await open(undefined, [
        { id: 'n', role: 'user', kind: 'notice', content: 'Marie joined', timestamp: 1 },
        { id: 'r', role: 'assistant', timestamp: 2, status: 'completed', segments: [
            { id: 'a', type: 'custom', subType: 'poll', fallback: 'A poll: tea or coffee?' }, { id: 'b', type: 'custom', subType: 'mute' },
        ] },
    ]);
    expect(screen.getByText('Marie joined')).toHaveStyle({ alignSelf: 'center' });
    expect(screen.getByText('A poll: tea or coffee?')).toBeOnTheScreen();
});

describe('a text that arrives', () => {
    const history = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: `old-${i}`, timestamp: 1, status: 'completed' as const }));

    test('draws its own message again, and no other', async () => {
        const drawn = new Map<string, number>();
        const Count = ({ text }: AparteMarkdownProps): ReactNode => {
            const key = text.slice(0, 5);
            drawn.set(key, (drawn.get(key) ?? 0) + 1);
            return <Text>{text}</Text>;
        };
        const session = createChatSession({ config: config({ pacing: { chunk: 2, delay: 6 } }), initial: history as AparteMessage[] });
        await render(<AparteChat session={session} markdown={Count} />);
        await say('hi');
        await screen.findByLabelText(W.stopButton);
        drawn.clear();
        await screen.findByLabelText(W.sendButton);
        await settle();
        for (const old of ['old-1', 'old-3', 'old-5', 'old-7']) expect(drawn.get(old) ?? 0).toBeLessThanOrEqual(1);
        expect(drawn.get('A rep') ?? 0).toBeGreaterThan(5);
    });

    // The system keeps the place of a person who reads higher by the rows of the list: one that grew under them would push it.
    test('is one row per paragraph, and the row that is over keeps its place in the list', async () => {
        const session = createChatSession({ config: config({ pacing: { chunk: 2, delay: 4 } }), initial: history as AparteMessage[] });
        await render(<AparteChat session={session} />);
        const keys = (): string[] => (screen.getByTestId('aparte-thread').props.data as { key: string }[]).map(({ key }) => key).reverse();
        await say('hi');
        await screen.findByText(/^A rep/);
        const during = keys();
        await screen.findByText('End.');
        await screen.findByLabelText(W.sendButton);
        const after = keys();
        const reply = session.getMessages().at(-1)!.id;
        expect(after.filter((key) => key.startsWith(reply))).toHaveLength(4);
        // Rows are added before the foot, and none is renamed.
        expect(after.slice(0, during.length - 1)).toEqual(during.slice(0, -1));
        expect(screen.getByTestId('aparte-thread')).toHaveProp('maintainVisibleContentPosition', { minIndexForVisible: 0, autoscrollToTopThreshold: 24 });
    });
});

test('the language is the one of the settings', async () => {
    const french = config();
    french.setLocale({ ...APARTE_DEFAULT_LOCALE, sendButton: 'Envoyer', inputPlaceholder: 'Écrivez…' });
    await render(<AparteChat session={createChatSession({ config: french })} />);
    expect(screen.getByLabelText('Envoyer')).toBeOnTheScreen();
    expect(screen.getByLabelText('Écrivez…')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByText(W.sendButton)).toBeNull());
});
