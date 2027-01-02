/** From a text to what a reader sees. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, StyleSheet, Text } from 'react-native';
import { createChatSession } from '@aparte/core/logic';
import { AparteChat, AparteMarkdown, type AparteMarkdownProps } from '../index.js';
import * as parse from '../markdown-parse.js';
import { W, config, say } from './harness.js';

declare const performance: { now(): number };

const show = (text: string): Promise<unknown> => render(<AparteMarkdown text={text} streaming={false} />);
const styleOf = (text: string): Record<string, unknown> => StyleSheet.flatten(screen.getByText(text).props.style as never);
/** Where a link goes stands between two marks that draw nothing: its words cannot turn it around. */
const apart = (name: string): string => name.replace(/ \(([^()]+)\)$/, '\u2066 ($1)\u2069');
/** Every text on the screen, once, from the outermost. */
const all = (): string => JSON.stringify(screen.toJSON());

test('a heading, bold, italic, code', async () => {
    await show('## Two parts\n\nSome **bold *both* here**, *italic*, `a*b*c`, 2 * 3 * 4 and snake_case_name.');
    expect(screen.getByRole('header', { name: 'Two parts' })).toBeOnTheScreen();
    expect(styleOf('italic')).toMatchObject({ fontStyle: 'italic' });
    expect(styleOf('both')).toMatchObject({ fontStyle: 'italic' });
    expect(styleOf('bold both here')).toMatchObject({ fontWeight: '700' });
    expect(styleOf('a*b*c').fontFamily).toBeTruthy();
    expect(screen.getByText(/2 \* 3 \* 4 and snake_case_name\./)).toBeOnTheScreen();
});

test("a heading has the web's size, over a text of 16", async () => {
    await show('# One\n\n## Two\n\n### Three\n\n#### Four\n\ntext');
    expect(['One', 'Two', 'Three', 'Four', 'text'].map((text) => styleOf(text)['fontSize'])).toEqual([26, 21, 18, 16, 16]);
});

test('a heading stuck to what surrounds it, and a line across', async () => {
    await show('Before\n# Title\nAfter\n\n---\n\nEnd');
    expect(screen.getByRole('header', { name: 'Title' })).toBeOnTheScreen();
    expect(screen.getByText('Before')).toBeOnTheScreen();
    expect(screen.getByText('After')).toBeOnTheScreen();
    expect(screen.queryByText(/---/)).toBeNull();
});

test('a code block, its language and its marks left out; one that is not closed yet too', async () => {
    await show('```ts\nconst x = 1;\n\nconst y = **2**;\n```');
    expect(screen.getByText('const x = 1;\n\nconst y = **2**;')).toBeOnTheScreen();
    await screen.rerender(<AparteMarkdown text={'```ts\nconst x'} streaming />);
    expect(screen.getByText('const x')).toBeOnTheScreen();
});

test('three marks that close on their own line are code in the text, not a block that swallows the rest', async () => {
    await show('1. Install:\n   ```npm i```\n2. Run **it**');
    expect(screen.getByText(/npm i/)).toBeOnTheScreen();
    expect(styleOf('npm i').fontFamily).toBeTruthy();
    expect(screen.getByText('2.')).toBeOnTheScreen();
    expect(styleOf('it')).toMatchObject({ fontWeight: '700' });
});

test('any space after the marks of a heading, and the line ends of Windows', async () => {
    await show('##\tHello big world\r\n\r\n- one\r\n- two\r\n\r\n###\u00a0Third ###');
    expect(screen.getByRole('header', { name: 'Hello big world' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Third' })).toBeOnTheScreen();
    expect(screen.getByText('one')).toBeOnTheScreen();
    expect(screen.getAllByText('•')).toHaveLength(2);
});

test('a list that is being written never leaves its block', () => {
    const list = '- one\n- two';
    for (let end = 6; end <= list.length; end++) expect(parse.blocksOf(list.slice(0, end))).toHaveLength(1);
    const steps = '1. one\n2. two';
    for (let end = 7; end <= steps.length; end++) expect(parse.blocksOf(steps.slice(0, end))).toHaveLength(1);
    // A dash on its own under a paragraph is no list.
    expect(parse.blocksOf('Some text\n-')).toHaveLength(1);
});

test('a list stuck to its paragraph, one inside the other, and a code block in an item', async () => {
    await show('To do:\n- one\n  goes on\n  - inside\n- two\n\n1. First:\n   ```\n   run\n     it\n   ```\n2. Second');
    expect(screen.getByText('To do:')).toBeOnTheScreen();
    expect(screen.getByText('one\ngoes on')).toBeOnTheScreen();
    expect(screen.getAllByText('•')).toHaveLength(3);
    const row = screen.getByText('inside').parent!;
    expect(StyleSheet.flatten(row.props.style as never)).toMatchObject({ marginStart: 12 });
    expect(screen.getByText('1.')).toBeOnTheScreen();
    expect(screen.getByText('run\n  it')).toBeOnTheScreen();
    expect(screen.getByText('2.')).toBeOnTheScreen();
});

test('a quote', async () => {
    await show('> It is **said**\n> twice');
    expect(screen.getByText('It is said\ntwice')).toBeOnTheScreen();
});

test('a table is lines a phone can show: each cell with its heading, no grid', async () => {
    await show('Here:\n| City | Sky |\n|---|:-:|\n| Lille | **grey**<br>wind |\n| Nice | |');
    expect(screen.getByText('City: Lille\nSky: grey\nwind')).toBeOnTheScreen();
    expect(screen.getByText(/City: Nice/)).toBeOnTheScreen();
    expect(all()).not.toContain('|');
    // While it is written: its two first lines are no text to read either.
    await screen.rerender(<AparteMarkdown text={'| City | Sky |\n|--'} streaming />);
    expect(all()).not.toContain('|');
});

test('a link to the web or to an address opens; any other is text', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await show('[web](https://en.wikipedia.org/wiki/Aside_(theatre)) [mail](mailto:a@b.c) see https://apartejs.dev/docs. [js](javascript:alert(1)) [tel](tel:+33) [app](intent:x#Intent;end) [page](/docs)');
    for (const name of ['web (en.wikipedia.org)', 'mail (a@b.c)', 'https://apartejs.dev/docs']) await fireEvent.press(screen.getByRole('link', { name: apart(name) }));
    expect(opened.mock.calls.flat()).toEqual(['https://en.wikipedia.org/wiki/Aside_(theatre)', 'mailto:a@b.c', 'https://apartejs.dev/docs']);
    for (const name of [/^js/, /^tel/, /^app( |$)/, /^page/]) expect(screen.queryByRole('link', { name })).toBeNull();
    expect(all()).not.toContain('javascript:');
    opened.mockRestore();
});

test('a link says where it goes, unless its words are the address already', async () => {
    await show([
        '[the docs](https://apartejs.dev/docs?a=1)', '[write to us](mailto:help@shop.fr?subject=Hi)', 'https://apartejs.dev/docs', '[apartejs.dev](https://apartejs.dev/)',
        '[https://my-bank.fr](https://evil.example/login)', 'https://my-bank.fr@evil.example', '[my bank](https://my-bank.fr@evil.example/)', '[**go**](http://evil.example:8080\\@my-bank.fr)',
        '[here](https:///evil.example/a)', '[mail](mailto:?to=a@evil.example)', '[https://t.co.my-bank.fr@t.co/](https://t.co.my-bank.fr@t.co/)', '[your bank](https://evil\u202E.example)',
    ].join(' '));
    for (const name of [
        'the docs (apartejs.dev)', 'write to us (help@shop.fr)', 'https://apartejs.dev/docs', 'apartejs.dev',
        'https://my-bank.fr (evil.example)', 'https://my-bank.fr@evil.example (evil.example)', 'my bank (evil.example)', 'go (evil.example:8080)',
        'here (evil.example)', 'mail (mailto:?to=a@evil.example)', 'https://t.co.my-bank.fr@t.co/ (t.co)', 'your bank (evil\\u202E.example)',
    ]) expect(screen.getByRole('link', { name: apart(name) })).toBeOnTheScreen();
});

test('a bold that is not closed yet stays as it is written', async () => {
    await show('It is **very');
    expect(screen.getByText('It is **very')).toBeOnTheScreen();
});

test('marks that meet, and marks that do not', async () => {
    await show('***both*** **a *b* c** *a **b** c* ``x`y`` ![a boat](https://x.y/b.png) [**go**](https://x.y) * not * a list** of [marks');
    expect(styleOf('x`y').fontFamily).toBeTruthy();
    expect(screen.getByRole('link', { name: apart('a boat (x.y)') })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: apart('go (x.y)') })).toBeOnTheScreen();
    expect(screen.getByText(/ \* not \* a list\*\* of \[marks$/)).toBeOnTheScreen();
});

test('a text that is nothing but marks is read in the time of its length', () => {
    const odd = ['*', '**a ', '*a ', '[', '[a](', '`', '`a``b', '![', '|', '|-', '- ', '> ', 'https://', '(', '_ '];
    for (const piece of odd) {
        const text = piece.repeat(40_000 / piece.length);
        const before = performance.now();
        for (const source of parse.blocksOf(text)) parse.readBlock(source);
        parse.spansOf(text);
        parse.spoken(text);
        // Read once for each mark, the shortest of these took seconds.
        expect(performance.now() - before).toBeLessThan(400);
    }
});

test('while 100 pieces arrive, a block that is over is not drawn again', async () => {
    const drawn = jest.spyOn(parse, 'readBlock');
    const start = 'First **paragraph**.\n\n- a list\n\nLast';
    await show(start);
    drawn.mockClear();
    for (let i = 1; i <= 100; i++) await act(async () => { await screen.rerender(<AparteMarkdown text={`${start}${' word'.repeat(i)}`} streaming />); });
    expect(drawn).toHaveBeenCalledTimes(100);
    expect(new Set(drawn.mock.calls.map(([source]) => source.slice(0, 4)))).toEqual(new Set(['Last']));
    drawn.mockRestore();
});

test("the app's own Markdown is given a block of the text, and whether it is still written", async () => {
    const given: AparteMarkdownProps[] = [];
    const Mine = (props: AparteMarkdownProps): React.ReactNode => { given.push(props); return <Text>{`[mine] ${props.text}`}</Text>; };
    const session = createChatSession({ config: config({ pacing: { chunk: 8, delay: 2 } }) });
    await render(<AparteChat session={session} markdown={Mine} />);
    await say('hi');
    await screen.findByText('[mine] End.');
    await screen.findByLabelText(W.sendButton);
    expect(given.some(({ streaming }) => streaming)).toBe(true);
    expect(given.at(-1)).toEqual({ text: 'End.', streaming: false });
    expect(screen.getByText('[mine] # Hello')).toBeOnTheScreen();
});
