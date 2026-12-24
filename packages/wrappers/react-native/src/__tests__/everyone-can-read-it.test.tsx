/** Read aloud, large, dark, from right to left, with a keyboard over it. */
import { StrictMode, type ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { createChatSession, type AparteMessage } from '@aparte/core/logic';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { AparteChat, aparteDarkTheme, aparteLightTheme } from '../index.js';
import { spoken } from '../markdown-parse.js';
import { W, asks, App, config, killed, memory, onDisk, only, press, say, settle } from './harness.js';

declare const __dirname: string;
/** The module the screen reads its hooks and components from, to answer in its place. */
const phone = jest.requireActual<{ [name: string]: string }>('react-native');
const answer = (name: string, value: unknown): void => { jest.spyOn(phone, name, 'get').mockReturnValue(value as string); };
/** What a voice was told. */
const listen = (): jest.SpyInstance => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    said.mockClear();
    return said;
};
afterEach(() => { jest.restoreAllMocks(); });

describe('a voice', () => {
    const old = [{ id: 'a', role: 'assistant', content: 'old', timestamp: 1, status: 'completed' }] as AparteMessage[];

    test('hears a reply once, when it is over, without its marks; a thread that opens says nothing (iOS)', async () => {
        const said = listen();
        await render(<AparteChat session={createChatSession({ config: config({ pacing: { chunk: 6, delay: 2 } }), initial: old })} />);
        await settle();
        expect(said).toHaveBeenCalledTimes(0);
        await say('hi');
        await screen.findByText('End.');
        await screen.findByLabelText(W.sendButton);
        expect(said.mock.calls).toEqual([['Hello A reply with bold and bad good. End.']]);
    });

    test('hears it from a region that changes (Android)', async () => {
        jest.replaceProperty(Platform, 'OS', 'android');
        const said = listen();
        await render(<AparteChat session={createChatSession({ config: config(), initial: old })} />);
        await settle();
        const region = screen.getByTestId('aparte-voice');
        expect(region).toHaveTextContent('');
        await say('hi');
        await waitFor(() => expect(region).toHaveTextContent('Hello A reply with bold and bad good. End.'));
        expect(said).not.toHaveBeenCalled();
    });

    test('hears why there is no reply, in its own language', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const said = listen();
        const session = createChatSession({ config: config() });
        await render(<AparteChat session={session} />);
        await say('down');
        await screen.findByLabelText(W.retry);
        expect(said.mock.calls).toEqual([[session.config.t('errorNoAnswer')]]);
    });

    test('hears that a tool waits for a yes, by its name, once; and again when the app opens on it, alone', async () => {
        const said = listen();
        const store = memory(1);
        await render(<App store={store} />);
        await settle();
        await say('weather');
        await screen.findByLabelText(W.approveTool);
        await settle();
        expect(said.mock.calls).toEqual([[asks('weather')]]);
        await waitFor(() => expect(onDisk(store)).toContain('awaiting-approval'));
        const disk = killed(store);
        await screen.unmount();
        said.mockClear();
        await render(<App store={disk} id={only(disk)} />);
        await screen.findByLabelText(W.approveTool);
        await settle();
        expect(said.mock.calls).toEqual([[asks('weather')]]);
        await press(W.approveTool);
        await screen.findByText('It is 14 °C.');
        await screen.findByLabelText(W.sendButton);
        expect(said).toHaveBeenCalledTimes(2);
    });

    test('hears once what waited before the chat was drawn, also where React mounts twice', async () => {
        const said = listen();
        const session = createChatSession({ config: config() });
        session.subscribe(() => undefined);
        void session.send('weather');
        await waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
        await render(<StrictMode><AparteChat session={session} /></StrictMode>);
        await settle();
        expect(said.mock.calls).toEqual([[asks('weather')]]);
        session.stop();
    });

    test('hears a second request whose id was used before', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const said = listen();
        const chat = config();
        chat.registerAIProvider(createScenarioProvider({ pacing: 'instant', turns: [[{ tool: 'weather', id: 'call_0' }], 'One.', [{ tool: 'weather', id: 'call_0' }], 'Two.'] }));
        await render(<AparteChat session={createChatSession({ config: chat })} />);
        for (const answer of ['One.', 'Two.']) {
            await say('go');
            await press(W.approveTool);
            await screen.findByText(answer);
            await screen.findByLabelText(W.sendButton);
        }
        expect(said.mock.calls.flat()).toEqual([asks('weather'), 'One.', asks('weather'), 'Two.']);
    });

    test('is given what it can listen to', () => {
        expect(spoken('# Title\n\n- **one** `two` [three](https://x.y)\n\n| a | b |')).toBe('Title - one two three a b');
        expect(spoken('word '.repeat(200))).toHaveLength(400);
    });

    test('reads the thread from its beginning: with one, the list is not drawn from its end', async () => {
        jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
        const session = createChatSession({ config: config(), initial: [{ id: 'q', role: 'user', content: 'first', timestamp: 0 }, ...old] as AparteMessage[] });
        await render(<AparteChat session={session} />);
        await settle();
        const list = screen.getByTestId('aparte-thread');
        expect((list.props.data as { key: string }[]).map(({ key }) => key)).toEqual(['q', 'a/content.0', 'a/foot']);
        expect(list.props.inverted).toBe(false);
    });

    test('has a name for every button', async () => {
        await render(<AparteChat session={createChatSession({ config: config() })} />);
        await say('weather');
        await press(W.approveTool);
        await screen.findByText('It is 14 °C.');
        await screen.findByLabelText(W.sendButton);
        for (const button of screen.getAllByRole('button')) expect(button.props.accessibilityLabel).toBeTruthy();
    });
});

describe('the colours', () => {
    const background = (): unknown => StyleSheet.flatten(screen.getByTestId('aparte-chat').props.style as never).backgroundColor;

    test("are the phone's palette, and the app's own wins in both", async () => {
        const session = createChatSession({ config: config() });
        answer('useColorScheme', () => 'light');
        await render(<AparteChat session={session} />);
        expect(background()).toBe(aparteLightTheme.background);
        await screen.unmount();
        answer('useColorScheme', () => 'dark');
        const { rerender } = await render(<AparteChat session={session} />);
        expect(background()).toBe(aparteDarkTheme.background);
        await rerender(<AparteChat session={session} theme={{ background: 'tomato' }} />);
        expect(background()).toBe('tomato');
        await screen.unmount();
        answer('useColorScheme', () => 'light');
        await render(<AparteChat session={session} theme={{ background: 'tomato' }} />);
        expect(background()).toBe('tomato');
    });

    /** WCAG: 4.5 for a text, 3 for a frame that says something. */
    const luminance = (hex: string): number => {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
        const [x, y] = [luminance(a), luminance(b)];
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    test.each([['light', aparteLightTheme], ['dark', aparteDarkTheme]] as const)('can be read, in %s', (_name, t) => {
        for (const ink of [t.text, t.muted, t.accent, t.danger]) for (const paper of [t.background, t.surface, t.field]) expect(contrast(ink, paper)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.onAccent, t.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.text, t.code)).toBeGreaterThanOrEqual(4.5);
    });
});

describe('the keyboard', () => {
    test('covers the room of the home indicator, and a header above is counted', async () => {
        const given: object[] = [];
        answer('KeyboardAvoidingView', (props: { children: ReactNode }) => { given.push(props); return props.children; });
        await render(<AparteChat session={createChatSession({ config: config() })} insets={{ top: 50, bottom: 34 }} keyboardOffset={60} />);
        expect(given[0]).toMatchObject({ behavior: 'padding', keyboardVerticalOffset: 26 });
        expect(screen.getByTestId('aparte-chat')).toHaveStyle({ paddingTop: 50, paddingBottom: 34 });
    });

    test("is the app's own affair when it says so", async () => {
        const Mine = ({ children }: { children: ReactNode }): ReactNode => <View testID="mine">{children}</View>;
        await render(<AparteChat session={createChatSession({ config: config() })} keyboard={Mine} />);
        expect(screen.getByTestId('mine')).toContainElement(screen.getByLabelText(W.inputPlaceholder));
    });
});

test('the box grows with the size the person reads at, and no text refuses that size', async () => {
    answer('useWindowDimensions', () => ({ width: 400, height: 800, scale: 2, fontScale: 1.5 }));
    await render(<AparteChat session={createChatSession({ config: config() })} />);
    expect(screen.getByLabelText(W.inputPlaceholder)).toHaveStyle({ maxHeight: 240 });
});

test('nothing is placed on the left or on the right, only at the start and at the end', () => {
    // Node's own, and no more of its types than that: the source is for a phone.
    const { readFileSync, readdirSync } = jest.requireActual<{ readFileSync(file: string, encoding: 'utf8'): string; readdirSync(folder: string): string[] }>('node:fs');
    const src = `${__dirname}/..`;
    const sources = readdirSync(src).filter((file) => /\.tsx?$/.test(file)).map((file) => readFileSync(`${src}/${file}`, 'utf8'));
    expect(sources.length).toBeGreaterThan(6);
    for (const source of sources) {
        expect(source).not.toMatch(/(margin|padding|border)(Left|Right)|\b(left|right):/);
        expect(source).not.toContain('allowFontScaling');
    }
});

test('code reads from left to right in every language', async () => {
    await render(<AparteChat session={createChatSession({ config: config(), initial: [{ id: 'a', role: 'assistant', content: '```\nx = 1\n```', timestamp: 1 }] as AparteMessage[] })} />);
    expect(screen.getByText('x = 1')).toHaveStyle({ writingDirection: 'ltr' });
});
