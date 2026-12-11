// @vitest-environment jsdom
/**
 * `setupQuoteSelection()`: a person selects part of a reply and quotes it into the composer, as a
 * pill the message then carries as a Markdown quote. A floating button for the pointer, a
 * "Quote" bubble action for the keyboard and touch. Off until called.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-chat-viewport.js';
import '../../bubble/aparte-chat-bubble.js';
import '../../composer/aparte-composer.js';
import '../../composer/aparte-composer-input.js';
import { setupQuoteSelection } from '../quote-selection.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import type { AparteMessage, AparteSegment, AparteToolCallSegment, AparteMessageToken } from '../../../types/index.js';

interface Viewport extends HTMLElement { setMessages(m: AparteMessage[]): void }
interface Input extends HTMLElement { getTokens(): AparteMessageToken[]; getValue(): string }

const call = {
    id: 'tool-c1', type: 'tool_call', messageId: 'a2', index: 1, status: 'resolved',
    toolCall: { id: 'c1', name: 'web_search', input: { q: 'lille' } }, result: '11°C',
} as AparteToolCallSegment;
const CONVERSATION: AparteMessage[] = [
    { id: 'u1', role: 'user', content: 'What is the weather in Lille?', timestamp: 1 },
    { id: 'a1', role: 'assistant', content: 'It is mild in Lille today.', timestamp: 2 },
    { id: 'a2', role: 'assistant', content: '', timestamp: 3, segments: [
        { id: 'a2-t', type: 'text', content: 'Rain is expected tomorrow.' } as AparteSegment, call,
    ] },
];

let stop: (() => void) | null = null;
afterEach(() => {
    stop?.();
    stop = null;
    document.getSelection()?.removeAllRanges();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

function mount(messages = CONVERSATION): { chat: HTMLElement; input: Input } {
    const chat = document.createElement('div');
    chat.setAttribute('data-aparte-chat', '');
    chat.innerHTML = '<aparte-chat-viewport></aparte-chat-viewport><aparte-composer><aparte-composer-input></aparte-composer-input></aparte-composer>';
    document.body.appendChild(chat);
    (chat.querySelector('aparte-chat-viewport') as Viewport).setMessages(messages);
    return { chat, input: chat.querySelector('aparte-composer-input') as Input };
}

const bubble = (id: string): HTMLElement => document.querySelector(`aparte-chat-bubble[message-id="${id}"]`) as HTMLElement;
/** The first text node under `root` that contains `word`. */
function textNode(root: Element, word: string): Text {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.includes(word)) return n as Text;
    throw new Error(`no text node with "${word}"`);
}
/** Selects `word` in `root`, or from `word` in `from` to `toWord` in `to`, as a person does. */
function select(from: Element, word: string, to: Element = from, toWord = word): void {
    const a = textNode(from, word);
    const b = textNode(to, toWord);
    const start = a.textContent!.indexOf(word);
    const end = b.textContent!.indexOf(toWord) + toWord.length;
    document.getSelection()!.setBaseAndExtent(a, start, b, end);
    document.dispatchEvent(new Event('selectionchange'));
}
const quoteButton = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.aparte-quote-btn:not([hidden])');

describe('the floating Quote button', () => {
    it('shows for a selection in the text of one reply, and inserts it as a quote pill', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        select(bubble('a1'), 'mild in Lille');
        const button = quoteButton();
        expect(button?.textContent).toContain('Quote');

        button!.click();
        expect(input.getTokens()).toEqual([expect.objectContaining({
            kind: 'quote', text: '> mild in Lille\n\n', data: { messageId: 'a1' },
        })]);
        // The draft's value is trimmed while nothing follows the pill; the token keeps its blank line.
        expect(input.getValue()).toBe('> mild in Lille');
        expect(document.activeElement?.closest('aparte-composer-input')).toBe(input);
        expect(document.querySelector('[role="status"].aparte-sr-only')?.textContent).toBe('Quote added to your message');
        expect(quoteButton()).toBeNull();
    });

    it('quotes a reply drawn from segments', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        select(bubble('a2'), 'Rain is expected');
        quoteButton()!.click();
        expect(input.getTokens()[0]?.data).toEqual({ messageId: 'a2' });
    });

    it('does not show across two messages, in the person\'s message, in a tool row, or with nothing selected', () => {
        stop = setupQuoteSelection();
        mount();
        select(bubble('a1'), 'mild', bubble('a2'), 'Rain');
        expect(quoteButton(), 'two messages').toBeNull();
        select(bubble('u1'), 'weather');
        expect(quoteButton(), 'the person\'s own message').toBeNull();
        select(bubble('a2'), 'web_search');
        expect(quoteButton(), 'a tool row').toBeNull();
        select(bubble('a1'), 'mild');
        expect(quoteButton()).not.toBeNull();
        document.getSelection()!.removeAllRanges();
        document.dispatchEvent(new Event('selectionchange'));
        expect(quoteButton(), 'nothing selected').toBeNull();
    });

    it('quotes only the words when the selection runs on past them, as a triple click does', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        const reply = bubble('a1');
        // The reply's chrome holds text of its own: a branch label, hidden at "1 / 1".
        const chrome = document.createElement('span');
        chrome.className = 'aparte-branch-label';
        chrome.hidden = true;
        chrome.textContent = '1 / 1';
        reply.querySelector('.aparte-message')!.append(chrome);
        const words = textNode(reply, 'mild');
        const range = document.createRange();
        range.setStart(words, words.textContent!.indexOf('It'));
        range.setEndAfter(reply);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));

        quoteButton()!.click();
        expect(input.getTokens()[0]?.text).toBe('> It is mild in Lille today.\n\n');
    });

    it('does not show for a selection that runs out of the transcript', () => {
        stop = setupQuoteSelection();
        const { chat } = mount();
        const after = document.createElement('p');
        after.textContent = 'Text of the page';
        chat.after(after);
        select(bubble('a1'), 'mild', after, 'Text');
        expect(quoteButton()).toBeNull();
    });

    it('cuts a selection longer than 4,000 characters', () => {
        stop = setupQuoteSelection({ format: (text) => text });
        const long = 'x'.repeat(4500);
        const { input } = mount([{ id: 'a1', role: 'assistant', content: long, timestamp: 1 }]);
        select(bubble('a1'), long);
        quoteButton()!.click();
        expect(input.getTokens()[0]?.text).toBe(`${'x'.repeat(4000)}…`);
    });

    it('formats the quote with the function given', () => {
        stop = setupQuoteSelection({ format: (text) => `«${text}» ` });
        const { input } = mount();
        select(bubble('a1'), 'mild');
        quoteButton()!.click();
        expect(input.getTokens()[0]?.text).toBe('«mild» ');
    });

    it('quotes every line of a selection that spans lines', () => {
        stop = setupQuoteSelection();
        const { input } = mount([{ id: 'a1', role: 'assistant', content: 'one', timestamp: 1 }]);
        const content = bubble('a1').querySelector('.aparte-content')!;
        content.innerHTML = '<p>first line</p><p>second line</p>';
        select(content, 'first', content, 'second line');
        quoteButton()!.click();
        expect(input.getTokens()[0]?.text).toMatch(/^> first line\n(>\n)?> second line\n\n$/);
    });

    it('closes on Escape and takes the key, so a launcher around the chat stays open', () => {
        stop = setupQuoteSelection();
        mount();
        select(bubble('a1'), 'mild');
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(escape);
        expect(escape.defaultPrevented).toBe(true);
        expect(quoteButton()).toBeNull();

        const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(again);
        expect(again.defaultPrevented, 'with no button the key is left alone').toBe(false);
    });

    it('keeps the selection when the button is pressed', () => {
        stop = setupQuoteSelection();
        mount();
        select(bubble('a1'), 'mild');
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        quoteButton()!.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
    });
});

describe('the Quote bubble action', () => {
    it('is offered on the replies of the AI, not on the person\'s messages', () => {
        stop = setupQuoteSelection();
        mount();
        expect(bubble('a1').querySelector('[data-action="custom:quote"]')).not.toBeNull();
        expect(bubble('u1').querySelector('[data-action="custom:quote"]')).toBeNull();
    });

    it('quotes the whole reply when nothing in it is selected', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        bubble('a1').querySelector<HTMLButtonElement>('[data-action="custom:quote"]')!.click();
        expect(input.getTokens()[0]).toEqual(expect.objectContaining({ text: '> It is mild in Lille today.\n\n', data: { messageId: 'a1' } }));
    });

    it('quotes what is selected in that reply', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        select(bubble('a1'), 'mild');
        bubble('a1').querySelector<HTMLButtonElement>('[data-action="custom:quote"]')!.click();
        expect(input.getTokens()[0]?.text).toBe('> mild\n\n');
    });

    it('quotes a reply\'s code as its lines, without the code card\'s header or the page\'s indentation', () => {
        stop = setupQuoteSelection();
        const { input } = mount([
            { id: 'u1', role: 'user', content: 'Show me', timestamp: 1 },
            { id: 'a3', role: 'assistant', content: '', timestamp: 2, segments: [
                { id: 'a3-t', type: 'text', content: 'Here it is:' } as AparteSegment,
                { id: 'a3-c', type: 'code', language: 'typescript', filename: 'add.ts', content: 'function add(a, b) {\n  return a + b;\n}' } as AparteSegment,
            ] },
        ]);
        bubble('a3').querySelector<HTMLButtonElement>('[data-action="custom:quote"]')!.click();
        const text = input.getTokens()[0]?.text ?? '';
        expect(text.startsWith('> Here it is:\n')).toBe(true);
        expect(text).not.toMatch(/typescript|add\.ts/);
        expect(text).toContain('\n> function add(a, b) {\n>   return a + b;\n> }\n\n');
    });

    it('quotes a formula by its TeX, once, not by the glyphs drawn for it', () => {
        stop = setupQuoteSelection();
        const { input } = mount();
        const tex = (source: string, display: boolean): string => `<span class="katex"><span class="katex-mathml"><math${display ? ' display="block"' : ''}><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup></mrow><annotation encoding="application/x-tex">${source}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">x2</span></span>`;
        bubble('a1').querySelector('.aparte-content')!.innerHTML = `<p>Area is ${tex('x^2', false)} here.</p><p>${tex('x^2', true)}</p>`;
        bubble('a1').querySelector<HTMLButtonElement>('[data-action="custom:quote"]')!.click();
        expect(input.getTokens()[0]?.text).toBe('> Area is $x^2$ here.\n> $$x^2$$\n\n');
    });
});

describe('a touch that turned into a scroll', () => {
    it('does not keep the button from showing for the next selection', () => {
        stop = setupQuoteSelection();
        mount();
        document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        document.dispatchEvent(new Event('pointercancel', { bubbles: true }));
        select(bubble('a1'), 'mild in Lille');
        expect(quoteButton()).not.toBeNull();
    });
});

describe('setupQuoteSelection()', () => {
    it('listens to nothing before it is called, and its stop takes everything back', () => {
        mount();
        select(bubble('a1'), 'mild');
        expect(quoteButton(), 'before the call').toBeNull();

        stop = setupQuoteSelection();
        select(bubble('a1'), 'mild');
        expect(quoteButton()).not.toBeNull();
        expect(aparteGlobalConfig.getActions('bubble').map((a) => a.id)).toContain('quote');

        stop();
        stop = null;
        expect(document.querySelector('.aparte-quote-btn')).toBeNull();
        expect(aparteGlobalConfig.getActions('bubble').map((a) => a.id)).not.toContain('quote');
        select(bubble('a1'), 'mild');
        expect(quoteButton(), 'after the stop').toBeNull();
    });
});
