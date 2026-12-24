/** The three roles: drawn bare, or by the app's own components. */
import type { ReactElement, ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { createChatSession, type RoleProps } from '@aparte/core/logic';
import { AparteChat, type AparteNativeKit } from '../index.js';
import { KitContext, Role } from '../kit.js';
import { config, say, settle } from './harness.js';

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
    expect(given[0]).toMatchObject({ label: 'Send', icon: 'send', disabled: true, tone: 'primary' });
    // The field is still ours.
    await fireEvent.changeText(screen.getByLabelText('Type a message...'), 'hi');
    await fireEvent.press(screen.getByText('[mine] Send'));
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
    await fireEvent.press(screen.getByText('[field] Type a message...'));
    expect(fields.at(-1)).toBe('hi');
    await fireEvent.press(screen.getByLabelText('Send'));
    await fireEvent.press(await screen.findByText('[row] Retry'));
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
    await render(<><Role role="button" ask={{ label: 'Archive', icon: 'custom:archive', iconOnly: true, onAct: act }} /><Role role="button" ask={{ label: 'Send', icon: 'send', iconOnly: true, onAct: act }} /></>);
    expect(screen.getByText('Archive')).toBeOnTheScreen();
    expect(screen.queryByText('Send')).toBeNull();
    expect(screen.getByLabelText('Send')).toHaveTextContent('↑');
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

// @ts-expect-error a role this version asks nobody for is no part of a native kit
const _menu: AparteNativeKit = { menu: () => null };
