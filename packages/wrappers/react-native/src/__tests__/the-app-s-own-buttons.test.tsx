/** The three roles: drawn bare, or by the app's own components. */
import type { ReactElement, ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { createChatSession, type RoleProps } from '@aparte/core/logic';
import { AparteChat, aparteDarkTheme, aparteLightTheme, type AparteNativeKit } from '../index.js';
import { KitContext, Role } from '../kit.js';
import { W, config, say, settle } from './harness.js';

declare const __dirname: string;
const quiet = (): { warn: jest.SpyInstance; restore(): void } => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    return { warn, restore: () => { warn.mockRestore(); error.mockRestore(); } };
};
const act = (): void => undefined;

test("the app's button takes the place of ours, on every key of the contract", async () => {
    const given: RoleProps<ReactNode>['button'][] = [];
    const kit: AparteNativeKit = { button: (props) => { given.push(props); return <Text onPress={props.onAct}>{`[mine] ${props.label}`}</Text>; } };
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} kit={kit} />);
    expect(Object.keys(given[0]!).sort()).toEqual([
        'badge', 'description', 'disabled', 'emphasis', 'expanded', 'icon', 'iconOnly', 'keys', 'label', 'onAct', 'pressed', 'shape', 'size', 'tone',
    ]);
    expect(given[0]).toMatchObject({ label: W.sendButton, icon: 'send', disabled: true, tone: 'primary' });
    // The field is still ours.
    await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), 'hi');
    await fireEvent.press(screen.getByText(`[mine] ${W.sendButton}`));
    await screen.findByText('End.');
});

test("the app's row of actions and field are asked the same way", async () => {
    const fields: string[] = [];
    const kit: AparteNativeKit = {
        actions: ({ items, onAct }) => items.map(({ id, label }) => <Text key={id} onPress={() => onAct(id)}>{`[row] ${label}`}</Text>),
        field: ({ label, value, onValue }) => { fields.push(value); return <Text onPress={() => onValue('hi')}>{`[field] ${label}`}</Text>; },
    };
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} kit={kit} />);
    await fireEvent.press(screen.getByText(`[field] ${W.inputPlaceholder}`));
    expect(fields.at(-1)).toBe('hi');
    await fireEvent.press(screen.getByLabelText(W.sendButton));
    await fireEvent.press(await screen.findByText(`[row] ${W.retry}`));
    await screen.findByText('2/2');
});

test('a component that throws gives its place back, said once, until the app gives another', async () => {
    const { warn, restore } = quiet();
    const bad: AparteNativeKit = { button: () => { throw new Error('no such font'); } };
    const good: AparteNativeKit = { button: ({ label }) => <Text>{`[mine] ${label}`}</Text> };
    const two = (kit: AparteNativeKit): ReactElement => <KitContext.Provider value={kit}><Role role="button" ask={{ label: 'One', onAct: act }} /><Role role="button" ask={{ label: 'Two', onAct: act }} /></KitContext.Provider>;
    const view = await render(two(bad));
    expect(screen.getByRole('button', { name: 'One' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Two' })).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('"button"');
    await view.rerender(two(good));
    expect(screen.getByText('[mine] One')).toBeOnTheScreen();
    restore();
});

test('what a button is, a voice is told', async () => {
    await render(<><Role role="button" ask={{ label: 'Off', disabled: true, onAct: act }} /><Role role="button" ask={{ label: 'On', pressed: true, onAct: act }} /><Role role="button" ask={{ label: 'More', expanded: false, onAct: act }} /></>);
    expect(screen.getByRole('button', { name: 'Off' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'On' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'More' })).toBeCollapsed();
});

test('an icon with no sign of ours shows its name in words, and a known one keeps its name for a voice', async () => {
    await render(<><Role role="button" ask={{ label: 'Archive', icon: 'custom:archive', iconOnly: true, onAct: act }} /><Role role="button" ask={{ label: W.sendButton, icon: 'send', iconOnly: true, onAct: act }} /></>);
    expect(screen.getByText('Archive')).toBeOnTheScreen();
    expect(screen.queryByText(W.sendButton)).toBeNull();
    expect(screen.getByLabelText(W.sendButton)).toHaveTextContent('↑');
});

test('every button is as large as a finger', async () => {
    const session = createChatSession({ config: config() });
    await render(<AparteChat session={session} />);
    await say('hi');
    await screen.findByText('End.');
    await settle();
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) expect(button).toHaveStyle({ minHeight: 44 });
});

/*
 * Waits for core to wear its new look (Stage): until then `theme.css` still has the colours of 1.x, and
 * this is red. The two files are then one palette, and neither moves alone.
 */
test.skip("the phone wears the web's colours", () => {
    const { readFileSync } = jest.requireActual<{ readFileSync(file: string, encoding: 'utf8'): string }>('node:fs');
    const css = readFileSync(`${__dirname}/../../../../core/src/styles/theme.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    /** The first value of a token: the light one stands before the dark one. */
    const [light, dark] = ['', '[data-aparte-theme="dark"]'].map((after) => {
        const from = css.slice(css.indexOf(after));
        return (token: string): string | undefined => new RegExp(`--aparte-${token}:\\s*([^;]+);`).exec(from)?.[1]!.trim().toLowerCase();
    }) as [(token: string) => string | undefined, (token: string) => string | undefined];
    const tokens = {
        background: 'bg', surface: 'surface-2', field: 'surface-1', code: 'surface-1', text: 'text', muted: 'text-muted', accent: 'primary', danger: 'error',
    } as const;
    for (const [theme, css] of [[aparteLightTheme, light], [aparteDarkTheme, dark]] as const) {
        for (const [key, token] of Object.entries(tokens)) expect([key, theme[key as keyof typeof tokens]]).toEqual([key, css(token)]);
        // A line is the ink at 11 %: React Native reads no `color-mix`.
        const ink = [1, 3, 5].map((at) => parseInt(theme.text.slice(at, at + 2), 16)).join();
        expect(theme.border).toBe(`rgba(${ink},.11)`);
    }
});

// @ts-expect-error a role this version asks nobody for is no part of a native kit
const _menu: AparteNativeKit = { menu: () => null };
