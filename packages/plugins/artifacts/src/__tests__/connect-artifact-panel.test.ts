/**
 * `connectArtifactPanel()`: the card's Open button, the panel and the layout, wired once.
 *
 * Open shows that very version in the panel and opens the pane; Close folds it and gives
 * the focus back to the button that opened it. Opening by itself is an option, off unless
 * the app asks, and never on a screen that shows one pane at a time.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { aparteGlobalConfig, getSegmentRenderer } from '@aparte/core';
import type { AparteMessage, AparteSegment, AparteToolCallSegment } from '@aparte/core';
import { setupArtifacts, artifactFromToolCall } from '../index.js';
import { connectArtifactPanel } from '../panel.js';
import type { AparteArtifactPanel, ArtifactPanelSplit } from '../panel.js';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { byName, namesOf } from '../../../../core/src/__tests__/role-hooks.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import type { AparteKit } from '../../../../core/src/roles/web.js';

let teardown: (() => void) | null = null;
let n = 0;

const call = (documentId: string, content: string): AparteToolCallSegment => ({
    id: `seg-${++n}`, type: 'tool_call', status: 'resolved', result: 'ok',
    toolCall: { id: `call-${n}`, name: 'create_artifact', input: {} },
    structuredResult: { documentId, mimeType: 'text/markdown', title: 'Plan', content },
});
const reply = (id: string, ...segments: AparteSegment[]): AparteMessage => ({ id, role: 'assistant', content: '', timestamp: 0, segments }) as AparteMessage;
const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

type Chat = HTMLElement & { messages: AparteMessage[] };

/** A chat, a split and a panel, as an app lays them out. The split is a plain element with the two properties. */
function page(messages: AparteMessage[] = []): { chat: Chat; panel: AparteArtifactPanel; split: ArtifactPanelSplit } {
    const split = Object.assign(document.createElement('div'), { single: false, pane: 'start' as const }) as ArtifactPanelSplit;
    // A method, so it reads the messages the element holds now: the tests replace them.
    const chat: Chat = Object.assign(document.createElement('div'), {
        messages,
        getMessages(this: { messages: AparteMessage[] }): AparteMessage[] { return this.messages; },
    });
    const panel = document.createElement('aparte-artifact-panel');
    split.append(chat, panel);
    document.body.append(split);
    return { chat, panel, split };
}

/** Draw a call's card in the chat, the way the bubble does, and return its Open button. */
function cardIn(chat: HTMLElement, segment: AparteToolCallSegment): HTMLButtonElement | null {
    const renderer = getSegmentRenderer('artifact')!;
    const artifact = artifactFromToolCall(segment);
    const host = document.createElement('div');
    host.innerHTML = renderer.render(artifact as never) as string;
    const element = host.firstElementChild as HTMLElement;
    chat.append(host);
    renderer.setup?.(element, artifact as never);
    return namesOf(element, 'button').includes('Open') ? byName<HTMLButtonElement>(element, 'button', 'Open') : null;
}

describe('connectArtifactPanel', () => {
    beforeEach(() => { teardown = setupArtifacts(); });
    afterEach(() => { teardown?.(); teardown = null; aparteGlobalConfig.reset(); aparteGlobalConfig.setKit(aparteKit); document.body.innerHTML = ''; });

    it('turns the card\'s Open button on, since it is what listens to it, and off again when undone', () => {
        const { chat, panel, split } = page();
        expect(cardIn(chat, call('doc_1', 'one'))).toBeNull();

        const disconnect = connectArtifactPanel({ chat, panel, split });
        expect(cardIn(chat, call('doc_1', 'one'))).not.toBeNull();

        disconnect();
        expect(cardIn(chat, call('doc_1', 'one'))).toBeNull();
    });

    it('with nothing to show, the split shows the chat alone', () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split });
        expect(split.single).toBe(true);
        expect(split.pane).toBe('start');
    });

    it('Open shows that version in the panel, opens the pane and moves the focus to the title', () => {
        const first = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', first), reply('a2', call('doc_1', 'two'))]);
        connectArtifactPanel({ chat, panel, split });
        split.single = true;

        cardIn(chat, first)!.click();

        expect(panel.shownVersion).toMatchObject({ documentId: 'doc_1', index: 1, content: 'one' });
        expect(split.single).toBe(false);
        expect(split.pane).toBe('end');
        expect(document.activeElement).toBe(panel.querySelector('.aparte-art-panel__title'));
    });

    it('Close folds the pane and gives the focus back to the button that opened it', () => {
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        connectArtifactPanel({ chat, panel, split });
        const open = cardIn(chat, segment)!;
        open.click();

        byName(panel, 'button', 'Close').click();

        expect(split.single).toBe(true);
        expect(split.pane).toBe('start');
        expect(document.activeElement).toBe(open);
    });

    const DRAWN: [string, () => AparteKit | null, true | 'line'][] = [
        ['the browser\'s button', () => null, true], ['aparté\'s look', () => aparteKit, true], ['a library', () => libraryKit(), true],
        ['a document on one line', () => aparteKit, 'line'], ['a document on one line, beside a library', () => libraryKit(), 'line'],
    ];
    it.each(DRAWN)('Close gives it back to Open drawn by %s', (_name, kit, open) => {
        teardown?.();
        teardown = setupArtifacts({ open });
        aparteGlobalConfig.setKit(kit());
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        connectArtifactPanel({ chat, panel, split });
        cardIn(chat, segment);
        const button = byName(chat, 'button', /^Open/);
        button.click();
        expect(panel.contains(document.activeElement)).toBe(true);
        byName(panel, 'button', 'Close').click();
        expect(document.activeElement).toBe(button);
    });

    it('Close with no button to go back to: the focus goes to the chat\'s composer, not nowhere', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        const input = Object.assign(document.createElement('aparte-composer-input'), { focused: 0, focusEnd() { this.focused++; } });
        chat.append(input);
        // Opened by itself: no card's button was pressed.
        chat.dispatchEvent(new CustomEvent('aparte-message-start', { bubbles: true }));
        chat.messages = [reply('a1', call('doc_1', 'one'))];
        chat.dispatchEvent(new CustomEvent('aparte-message-done', { bubbles: true }));
        await frame(); await frame();

        // As in a browser that does not focus a clicked button: the focus is on the body.
        (document.activeElement as HTMLElement | null)?.blur();
        byName(panel, 'button', 'Close').dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(input.focused).toBe(1);
    });

    it('Close leaves the focus alone when it is somewhere else on the page', () => {
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        connectArtifactPanel({ chat, panel, split });
        const input = Object.assign(document.createElement('aparte-composer-input'), { focused: 0, focusEnd() { this.focused++; } });
        chat.append(input);
        const elsewhere = document.createElement('input');
        document.body.append(elsewhere);
        elsewhere.focus();

        panel.dispatchEvent(new CustomEvent('aparte-artifact-panel-close', { bubbles: true }));

        expect(input.focused).toBe(0);
        expect(document.activeElement).toBe(elsewhere);
    });

    it('the panel can sit in the first pane', () => {
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        connectArtifactPanel({ chat, panel, split, pane: 'start' });
        cardIn(chat, segment)!.click();
        expect(split.pane).toBe('start');
        byName(panel, 'button', 'Close').click();
        expect(split.pane).toBe('end');
    });

    it('works with no split: the app shows and hides the panel from the two callbacks', () => {
        const segment = call('doc_1', 'one');
        const { chat, panel } = page([reply('a1', segment)]);
        const seen: string[] = [];
        connectArtifactPanel({ chat, panel, onOpen: () => seen.push('open'), onClose: () => seen.push('close') });
        cardIn(chat, segment)!.click();
        byName(panel, 'button', 'Close').click();
        expect(seen).toEqual(['open', 'close']);
    });

    const say = (chat: Chat, name: string): void => { chat.dispatchEvent(new CustomEvent(name, { bubbles: true })); };
    /** A whole turn that leaves the conversation as `messages`. */
    async function turn(chat: Chat, messages: AparteMessage[]): Promise<void> {
        say(chat, 'aparte-message-start');
        chat.messages = messages;
        say(chat, 'aparte-message-done');
        await frame(); await frame();
    }

    it('does not open by itself unless asked', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split });
        await turn(chat, [reply('a1', call('doc_1', 'one'))]);
        expect(split.single).toBe(true);
    });

    it('autoOpen: a document written in a turn opens the pane, without taking the focus from the composer', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        const composer = document.createElement('textarea');
        document.body.append(composer);
        composer.focus();

        await turn(chat, [reply('a1', call('doc_1', 'one'))]);

        expect(split.single).toBe(false);
        expect(split.pane).toBe('end');
        expect(panel.shownVersion?.content).toBe('one');
        expect(document.activeElement).toBe(composer);
    });

    it('autoOpen: the pane opens when the document is written, not when the turn ends', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split, autoOpen: true });

        say(chat, 'aparte-message-start');
        chat.messages = [reply('a1', call('doc_1', 'one'))];
        // What a card in the reply says when it is drawn; the turn is still running.
        say(chat, 'aparte-artifact-change');
        await frame(); await frame();

        expect(split.single).toBe(false);
        expect(panel.shownVersion?.content).toBe('one');
    });

    it('autoOpen: a new version of a document somebody had gone back in is shown at that new version', async () => {
        const first = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', first), reply('a2', call('doc_1', 'two'))]);
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        cardIn(chat, first)!.click();
        expect(panel.shownVersion?.index).toBe(1);

        await turn(chat, [...chat.messages, reply('a3', call('doc_1', 'three'))]);
        expect(panel.shownVersion).toMatchObject({ index: 3, content: 'three' });
    });

    it('autoOpen: a turn that wrote no document opens nothing', async () => {
        const { chat, panel, split } = page([reply('a1', call('doc_1', 'one'))]);
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        split.single = true;
        await turn(chat, [...chat.messages, reply('a2', { id: 't', type: 'text', content: 'done' } as AparteSegment)]);
        expect(split.single).toBe(true);
    });

    it('autoOpen: a conversation that is opened is not news, even though its cards are drawn', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        chat.messages = [reply('a1', call('doc_1', 'one'))];
        // No turn is running: the cards of a stored conversation say they were drawn, then it is loaded.
        say(chat, 'aparte-artifact-change');
        say(chat, 'aparte-conversation-loaded');
        await frame(); await frame();
        expect(split.single).toBe(true);
    });

    it('autoOpen: on a screen that shows one pane at a time, the reader stays on the chat', async () => {
        const { chat, panel, split } = page();
        connectArtifactPanel({ chat, panel, split, autoOpen: true });
        split.setAttribute('data-stacked', '');
        await turn(chat, [reply('a1', call('doc_1', 'one'))]);
        expect(split.pane).toBe('start');
        expect(split.single).toBe(true);
    });

    it('another conversation: nothing stays pinned from the last one', async () => {
        const first = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', first), reply('a2', call('doc_1', 'two'))]);
        connectArtifactPanel({ chat, panel, split });
        cardIn(chat, first)!.click();
        expect(panel.getAttribute('document-id')).toBe('doc_1');

        chat.messages = [reply('b1', call('doc_other', 'another thread'))];
        say(chat, 'aparte-conversation-loaded');
        await frame(); await frame();

        expect(panel.hasAttribute('document-id')).toBe(false);
        expect(panel.shownVersion?.content).toBe('another thread');
        // It had a document to show: the pane somebody opened stays open.
        expect(split.single).toBe(false);
    });

    it('another conversation with no document: the pane is not left open on nothing', async () => {
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        const closed: string[] = [];
        connectArtifactPanel({ chat, panel, split, onClose: () => closed.push('closed') });
        cardIn(chat, segment)!.click();
        expect(split.single).toBe(false);

        chat.messages = [];
        say(chat, 'aparte-conversation-loaded');
        await frame(); await frame();

        expect(split.single).toBe(true);
        expect(split.pane).toBe('start');
        expect(closed).toEqual(['closed']);
    });

    it('undone, it listens to nothing', () => {
        const segment = call('doc_1', 'one');
        const { chat, panel, split } = page([reply('a1', segment)]);
        const disconnect = connectArtifactPanel({ chat, panel, split });
        const open = cardIn(chat, segment)!;
        disconnect();
        split.single = true;
        open.click();
        expect(split.single).toBe(true);
    });
});
