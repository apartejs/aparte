import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig, aparteGlobalConfig } from '../../../config/aparte-config.js';
import { attachConfig, detachConfig } from '../../../config/config-context.js';
import { offerOpenConversation } from '../../../conversations/open-conversation.js';
import { defineViews, type AparteViews, type AparteViewsChangeDetail } from '../aparte-views.js';
import type { AparteView, AparteViewType } from '../kinds.js';
import { AparteConversationManager } from '../../../conversations/conversation-manager.js';
import { registerView } from '../kinds.js';
import type { AparteViewsState } from '../open-views.js';
import type { AparteConversation, AparteStorageAdapter } from '../../../conversations/types.js';
import { SETTLE_MS } from '../agent-calls.js';
import { toolLineOf } from '../../../utils/tool-line.js';

defineViews();

/** What a test kind does with its box: writes its title, and keeps everything it was told. */
interface Seen { host: HTMLElement; told: AparteView[]; destroyed: number; focused: number }
const seen = new Map<string, Seen>();
const kind = (id: string, more: Partial<AparteViewType> = {}): AparteViewType => ({
    id, label: id[0]!.toUpperCase() + id.slice(1),
    mount(host, view) {
        const log: Seen = { host, told: [view], destroyed: 0, focused: 0 };
        seen.set(`${view.conversation ?? ''}/${view.id}`, log);
        host.textContent = view.title;
        return { update: (next) => { log.told.push(next); }, destroy: () => { log.destroyed++; }, focus: () => { log.focused++; } };
    },
    ...more,
});

/** As small a store of conversations as the manager needs. */
function memoryStore(): AparteStorageAdapter {
    const rows = new Map<string, AparteConversation>();
    return {
        loadAll: async () => [...rows.values()],
        save: async (one: AparteConversation) => { rows.set(one.id, one); },
        delete: async (id: string) => { rows.delete(id); },
    } as unknown as AparteStorageAdapter;
}

let chat: HTMLElement;
let views: AparteViews;
let button: HTMLButtonElement;
const changes: AparteViewsChangeDetail[] = [];

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const row = (): string[] => [...views.querySelectorAll<HTMLElement>('.aparte-views__tab')].map((tab) => tab.querySelector('.aparte-views__name button')!.textContent!.trim());
const tab = (title: string): HTMLButtonElement => [...views.querySelectorAll<HTMLButtonElement>('.aparte-views__name button')].find((el) => el.textContent!.trim() === title)!;
const cross = (title: string): HTMLButtonElement => tab(title).closest('.aparte-views__tab')!.querySelector('.aparte-views__cross button')!;
const shown = (): string[] => [...views.querySelectorAll<HTMLElement>('.aparte-views__view:not([hidden])')].map((el) => el.textContent!);
const press = (el: Element, key: string, more: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
    el.dispatchEvent(event);
    return event;
};
/** The agent, as the chat hears it: a reply on screen, and what its run says. */
const say = (event: Record<string, unknown>, messageId = 'a1'): void => {
    for (const hear of aparteGlobalConfig.getRunEventObservers()) hear(event as never, { messageId } as never);
};

beforeEach(async () => {
    seen.clear();
    changes.length = 0;
    document.body.innerHTML = `
        <button id="toggle" data-aparte-views-toggle="views"><span data-aparte-views-mark hidden></span></button>
        <aparte-views id="views" for="chat"></aparte-views>
        <div id="chat"><div message-id="a1"></div></div>`;
    chat = document.getElementById('chat')!;
    views = document.querySelector('aparte-views')!;
    button = document.querySelector('#toggle')!;
    views.addEventListener('aparte-views-change', (e) => changes.push((e as CustomEvent<AparteViewsChangeDetail>).detail));
    views.registerView(kind('changes', { unique: true, keys: 'Ctrl+Shift+D', hint: '+4 −1' }));
    views.registerView(kind('terminal', { keys: 'Ctrl+`' }));
    views.registerView(kind('document', { listed: false }));
    views.registerView(kind('log', { unique: true, follows: ['run_command'], listed: false }));
    await tick();
});
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

describe('<aparte-views>', () => {
    it('starts with nothing open, out of sight', () => {
        expect(views.visible).toBe(false);
        expect(views.hidden).toBe(true);
        expect(views.state).toEqual({ open: [], shown: null, visible: false });
        expect(seen.size).toBe(0);
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(button.getAttribute('aria-controls')).toBe('views');
    });

    it('shows, from the button of the page, the list of what can be opened', () => {
        button.click();
        expect(views.hidden).toBe(false);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        const offers = [...views.querySelectorAll('.aparte-views__none button')];
        expect(offers.map((el) => el.firstChild!.textContent)).toEqual(['Changes +4 −1', 'Terminal']);
        expect(offers[1]!.getAttribute('aria-keyshortcuts')).toBe('Ctrl+`');
        expect(changes.at(-1)).toMatchObject({ visible: true, by: 'person' });
        button.click();
        expect(views.hidden).toBe(true);
    });

    it('opens the same kind twice, each alive, one on screen', () => {
        views.open('terminal');
        views.open('terminal');
        expect(views.visible).toBe(true);
        expect(row()).toEqual(['Terminal', 'Terminal 2']);
        expect(shown()).toEqual(['Terminal 2']);
        tab('Terminal').click();
        expect(shown()).toEqual(['Terminal']);
        const [first, second] = [...seen.values()];
        expect(first!.destroyed + second!.destroyed).toBe(0);
        expect(second!.told.map((view) => view.shown)).toEqual([true, false]);
        // Chosen by the person: they go on in it.
        expect(first!.focused).toBe(1);
    });

    it('opens from the + as many as it is asked, with the focus in the view', async () => {
        views.open('terminal');
        const add = views.querySelector<HTMLButtonElement>('.aparte-views__add button')!;
        add.click();
        await tick();
        const entries = [...document.querySelectorAll<HTMLElement>('[data-menu-action]')];
        expect(entries.map((el) => el.getAttribute('data-menu-action'))).toEqual(['changes', 'terminal']);
        expect(entries[0]!.querySelector('kbd')!.textContent).toBe('Ctrl+Shift+D');
        entries[1]!.click();
        await tick();
        expect(row()).toEqual(['Terminal', 'Terminal 2']);
        expect([...seen.values()][1]!.focused).toBe(1);
    });

    it('goes back to a kind that opens once, and to a thing already open', () => {
        const first = views.open('changes');
        views.open('document', { id: 'doc', label: 'Notes', data: 1 });
        expect(views.open('changes')).toBe(first);
        views.open('document', { id: 'doc', data: 2 });
        expect(row()).toEqual(['Changes', 'Notes']);
        expect(seen.get('/doc')!.told.at(-1)).toMatchObject({ title: 'Notes', data: 2, shown: true });
    });

    it('destroys what a cross closes, and shows its neighbour with the focus', () => {
        views.open('terminal');
        views.open('terminal');
        const [first, second] = [...seen.values()];
        tab('Terminal 2').focus();
        cross('Terminal 2').click();
        expect(second!.destroyed).toBe(1);
        expect(second!.host.isConnected).toBe(false);
        expect(first!.destroyed).toBe(0);
        expect(row()).toEqual(['Terminal']);
        expect(document.activeElement).toBe(tab('Terminal'));
    });

    it('closes one that is not on screen from its tab, and stays there in the row', () => {
        for (let i = 0; i < 3; i++) views.open('terminal');
        tab('Terminal').focus();
        press(tab('Terminal'), 'Delete');
        expect(row()).toEqual(['Terminal 2', 'Terminal 3']);
        expect(shown()).toEqual(['Terminal 3']);
        expect(document.activeElement).toBe(tab('Terminal 2'));
    });

    it('gives the room back to the chat when the last one closes, the focus on the button of the page', () => {
        button.getClientRects = () => [{}] as never;
        views.open('terminal');
        tab('Terminal').focus();
        press(tab('Terminal'), 'Delete');
        expect(views.visible).toBe(false);
        expect(document.activeElement).toBe(button);
        expect(changes.at(-1)).toMatchObject({ open: [], visible: false, by: 'person' });
    });

    it('closes with the middle button, and asks before', () => {
        views.open('terminal');
        const asked = vi.fn((e: Event) => e.preventDefault());
        views.addEventListener('aparte-view-close', asked, { once: true });
        const middle = (): boolean => tab('Terminal').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
        middle();
        expect((asked.mock.calls[0]![0] as CustomEvent).detail).toEqual({ id: 'terminal-1', type: 'terminal', by: 'person' });
        expect(row()).toEqual(['Terminal']);
        middle();
        expect(row()).toEqual([]);
    });

    it('has one tab stop, moved by the arrows, and the crosses are not in the way', () => {
        views.open('terminal');
        views.open('terminal');
        views.open('changes');
        const stops = (): string[] => [...views.querySelectorAll<HTMLElement>('.aparte-views__tabs button')].filter((el) => el.tabIndex === 0).map((el) => el.textContent!.trim());
        expect(stops()).toEqual(['Changes']);
        tab('Changes').focus();
        press(tab('Changes'), 'ArrowRight');
        expect(document.activeElement).toBe(tab('Terminal'));
        expect(stops()).toEqual(['Terminal']);
        press(tab('Terminal'), 'End');
        expect(document.activeElement).toBe(tab('Changes'));
        press(tab('Changes'), 'ArrowLeft');
        expect(document.activeElement).toBe(tab('Terminal 2'));
        // Reached, not chosen: what is on screen has not moved.
        expect(shown()).toEqual(['Changes']);
    });

    it('keeps its tab stop when a library draws a button again', async () => {
        views.open('terminal');
        const old = tab('Terminal');
        const fresh = old.cloneNode(true) as HTMLButtonElement;
        fresh.removeAttribute('tabindex');
        old.replaceWith(fresh);
        const other = cross('Terminal');
        const freshCross = other.cloneNode(true) as HTMLButtonElement;
        freshCross.removeAttribute('tabindex');
        other.replaceWith(freshCross);
        await tick();
        expect(freshCross.tabIndex).toBe(-1);
        expect(fresh.tabIndex).toBe(0);
    });

    it('hears its shortcuts anywhere on the page: show, then hide', () => {
        expect(press(document.body, '²', { code: 'Backquote', ctrlKey: true }).defaultPrevented).toBe(true);
        expect(row()).toEqual(['Terminal']);
        expect([...seen.values()][0]!.focused).toBe(1);
        views.open('changes');
        press(document.body, '`', { code: 'Backquote', ctrlKey: true });
        expect(row()).toEqual(['Terminal', 'Changes']);
        expect(shown()).toEqual(['Terminal']);
        press(document.body, '`', { code: 'Backquote', ctrlKey: true });
        expect(views.visible).toBe(false);
        press(document.body, 'D', { code: 'KeyD', ctrlKey: true, shiftKey: true });
        expect(shown()).toEqual(['Changes']);
        expect(press(document.body, 'd', { code: 'KeyD', ctrlKey: true }).defaultPrevented).toBe(false);
    });

    it('leaves a key alone to who is writing, and knows a key by its name', () => {
        views.registerView(kind('one', { keys: 'T' }));
        views.registerView(kind('two', { keys: 'Ctrl+Shift+1' }));
        views.registerView(kind('three', { keys: 'Alt+Up' }));
        views.registerView(kind('four', { keys: 'Ctrl+Alt+E' }));
        const field = document.body.appendChild(document.createElement('input'));
        press(field, 't');
        expect(views.state.open).toEqual([]);
        press(document.body, 't');
        press(field, '!', { code: 'Digit1', ctrlKey: true, shiftKey: true });
        press(field, 'ArrowUp', { altKey: true });
        press(field, '€', { code: 'KeyE', ctrlKey: true, altKey: true, modifierAltGraph: true });
        expect(row()).toEqual(['One', 'Two', 'Three']);
    });

    it('takes a shortcut in the pane the person is in, when the page has two', async () => {
        document.body.insertAdjacentHTML('beforeend', '<div id="other-chat"><input></div><aparte-views for="other-chat"></aparte-views>');
        const other = document.querySelectorAll('aparte-views')[1] as AparteViews;
        other.registerView(kind('terminal', { keys: 'Ctrl+`' }));
        await tick();
        const field = document.querySelector<HTMLInputElement>('#other-chat input')!;
        field.focus();
        press(field, '`', { code: 'Backquote', ctrlKey: true });
        expect([views.visible, other.visible]).toEqual([false, true]);
    });

    it('finds the chat that comes after it, and the one that takes its place', async () => {
        chat.remove();
        await tick();
        const next = document.createElement('div');
        next.id = 'chat';
        next.innerHTML = '<div message-id="a1"></div>';
        offerOpenConversation(next, () => 'c9');
        document.body.append(next);
        await tick();
        expect(views.conversation).toBe('c9');
        vi.useFakeTimers();
        say({ type: 'tool-start', toolCallId: 't1', name: 'run_command', input: {} });
        vi.advanceTimersByTime(SETTLE_MS);
        expect(views.state.open).toHaveLength(1);
    });

    it('puts the focus in what the person opened, from a button of the app too', () => {
        views.open('terminal', { by: 'person' });
        expect([...seen.values()][0]!.focused).toBe(1);
    });

    it('keeps the buttons of the list where they are as it is drawn again', async () => {
        button.click();
        const offer = [...views.querySelectorAll<HTMLButtonElement>('.aparte-views__none button')][1]!;
        offer.focus();
        views.registerView(kind('changes', { unique: true, hint: '+9 −9' }));
        await tick();
        expect(document.activeElement).toBe(offer);
        expect(offer.isConnected).toBe(true);
    });

    it('lets go of a view that closes itself as it is drawn', () => {
        const gone = vi.fn();
        views.registerView(kind('brief', { mount: (_host, view) => { view.close(); return { update() {}, destroy: gone }; } }));
        views.open('brief');
        expect(gone).toHaveBeenCalledOnce();
        expect(row()).toEqual([]);
    });

    it('is told when it is out of sight, and closes nothing by hiding', () => {
        views.open('terminal');
        const log = [...seen.values()][0]!;
        views.visible = false;
        expect(log.told.at(-1)!.shown).toBe(false);
        expect(log.destroyed).toBe(0);
        views.visible = true;
        expect(log.told.at(-1)!.shown).toBe(true);
        expect(row()).toEqual(['Terminal']);
    });

    it('renames a tab, and puts a word on it', () => {
        const id = views.open('terminal');
        views.update(id, { label: 'pnpm dev', badge: '3' });
        expect(tab('pnpm dev 3')).toBeDefined();
        expect(views.state.open).toEqual([{ id, type: 'terminal', label: 'pnpm dev' }]);
        expect(changes.at(-1)!.open[0]!.label).toBe('pnpm dev');
        views.update(id, { badge: null });
        expect(row()).toEqual(['pnpm dev']);
    });

    it('gives back what was open, and draws it when it is looked at', () => {
        views.restore = () => ({ open: [{ id: 'a', type: 'terminal' }, { id: 'b', type: 'terminal', number: 2 }], shown: 'b', visible: true });
        expect(row()).toEqual(['Terminal', 'Terminal 2']);
        expect([...seen.keys()]).toEqual(['/b']);
        tab('Terminal').click();
        expect([...seen.keys()]).toEqual(['/b', '/a']);
    });

    it('waits for a kind told later, and loses nothing meanwhile', async () => {
        views.restore = () => ({ open: [{ id: 'm', type: 'map', data: { at: 'Lyon' } }], shown: 'm', visible: true });
        expect(row()).toEqual([]);
        expect(views.state.open).toHaveLength(1);
        const back = views.registerView(kind('map'));
        await tick();
        expect(row()).toEqual(['Map']);
        expect(seen.get('/m')!.told[0]!.data).toEqual({ at: 'Lyon' });
        // A framework takes its component back and gives it again.
        back();
        expect(seen.get('/m')!.destroyed).toBe(1);
        views.registerView(kind('map'));
        await tick();
        expect(row()).toEqual(['Map']);
        expect(seen.get('/m')!.destroyed).toBe(0);
    });

    it('says what failed to open, and goes on', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        views.registerView(kind('broken', { mount: () => { throw new Error('no'); } }));
        views.open('broken');
        expect(error).toHaveBeenCalled();
        expect(row()).toEqual(['Broken']);
        views.close(views.state.shown!);
        expect(row()).toEqual([]);
        error.mockRestore();
    });

    it('says in its box that a view failed to open, and tries again once it is closed and opened', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        let fails = true;
        const sound = kind('log2', { unique: true });
        views.registerView({ ...sound, mount: (host, view) => {
            host.innerHTML = '<p>half</p>';
            if (fails) throw new Error('no map');
            return sound.mount(host, view);
        } });
        views.open('log2');
        expect(shown()).toEqual(['Failed']);
        expect(views.querySelector('.aparte-views__view:not([hidden]) [role="alert"]')).not.toBeNull();
        // Said in the words of the chat, whenever they change.
        aparteGlobalConfig.extendLocale({ toolFailed: 'Échec' });
        return tick().then(() => {
            expect(shown()).toEqual(['Échec']);
            aparteGlobalConfig.extendLocale({ toolFailed: 'Failed' });
            fails = false;
            views.close('log2');
            views.open('log2');
            expect(shown()).toEqual(['Log2']);
            error.mockRestore();
        });
    });
});

describe('the views of each conversation', () => {
    it('stays shown when its first conversation is named after it was, and only that once', () => {
        document.body.innerHTML = '<aparte-views></aparte-views>';
        const views = document.querySelector<AparteViews>('aparte-views')!;
        views.setAttribute('visible', '');
        views.setAttribute('conversation', 'one');
        expect(views.visible).toBe(true);
        expect(views.hasAttribute('visible')).toBe(true);
        views.setAttribute('conversation', 'two');
        expect(views.visible).toBe(false);
        // What the app kept of the first one has the last word.
        document.body.innerHTML = '<aparte-views></aparte-views>';
        const kept = document.querySelector<AparteViews>('aparte-views')!;
        kept.restore = (id) => (id === 'one' ? { open: [], shown: null, visible: false } : null);
        kept.setAttribute('visible', '');
        kept.setAttribute('conversation', 'one');
        expect(kept.visible).toBe(false);
    });

    it('takes the conversation from its attribute too, in the page from the start or written since', () => {
        document.body.innerHTML = '<aparte-views conversation="one"></aparte-views>';
        const views = document.querySelector<AparteViews>('aparte-views')!;
        expect(views.conversation).toBe('one');
        views.registerView({ id: 'note', label: 'Note', mount: () => ({ update() {}, destroy() {} }) });
        views.open('note');
        views.setAttribute('conversation', 'two');
        expect(views.conversation).toBe('two');
        expect(views.state.open).toEqual([]);
        views.setAttribute('conversation', 'one');
        expect(views.state.open).toHaveLength(1);
        views.removeAttribute('conversation');
        expect(views.conversation).toBeNull();
        // Moved in the page, it keeps what the app said since.
        views.conversation = 'two';
        document.body.append(views);
        expect(views.conversation).toBe('two');
    });

    it('hides them, alive, when another opens, and shows them again', () => {
        views.conversation = 'one';
        views.open('terminal');
        const mine = seen.get('one/terminal-1')!;
        views.conversation = 'two';
        expect(row()).toEqual([]);
        expect(views.visible).toBe(false);
        expect(mine.told.at(-1)!.shown).toBe(false);
        views.open('terminal');
        views.conversation = 'one';
        expect(shown()).toEqual(['Terminal']);
        expect(views.visible).toBe(true);
        expect(mine.destroyed).toBe(0);
        expect(seen.size).toBe(2);
        views.forget('two');
        expect(seen.get('two/terminal-1')!.destroyed).toBe(1);
        views.forget('one');
        expect(mine.destroyed).toBe(1);
        expect(row()).toEqual([]);
        expect(views.visible).toBe(false);
    });

    it('gives each one what was kept for it, the first time it is shown', async () => {
        const kept: Record<string, AparteViewsState> = {
            one: { open: [{ id: 'a', type: 'terminal' }], shown: 'a', visible: true },
            two: { open: [{ id: 'b', type: 'terminal', label: 'pnpm dev' }], shown: 'b', visible: false },
        };
        const restore = vi.fn((conversation: string | null) => (conversation === 'two' ? Promise.resolve(kept['two']) : kept[conversation ?? '']));
        views.restore = restore;
        views.conversation = 'one';
        expect(shown()).toEqual(['Terminal']);
        const mine = seen.get('one/a')!;
        views.conversation = 'two';
        await tick();
        expect(row()).toEqual(['pnpm dev']);
        expect(views.visible).toBe(false);
        views.conversation = 'one';
        // A function written again in a render is the same one: nothing is read again, nor drawn again.
        views.restore = (conversation) => restore(conversation);
        expect(restore.mock.calls.map(([one]) => one)).toEqual([null, 'one', 'two']);
        expect(mine.destroyed).toBe(0);
        // Nothing was said of all that: an app would write over what it has not read yet.
        expect(changes).toEqual([]);
    });

    it('does not write over what the person opened while the store was read', async () => {
        views.restore = () => Promise.resolve({ open: [{ id: 'a', type: 'changes' }], shown: 'a', visible: true });
        views.open('terminal');
        await tick();
        expect(row()).toEqual(['Terminal']);
    });

    describe('the agent opens its own before the store answers', () => {
        let give!: (state: AparteViewsState | null) => void;
        const slow = (): void => { views.restore = () => new Promise((done) => { give = done; }); };
        const works = async (): Promise<void> => {
            say({ type: 'tool-start', toolCallId: 'c1', name: 'run_command', input: {} });
            say({ type: 'tool-resolved', toolCallId: 'c1' });
            await tick();
        };
        const kept: AparteViewsState = { open: [{ id: 'd', type: 'document', label: 'Plan' }, { id: 'terminal-1', type: 'terminal' }], shown: 'd', visible: true };

        it('what was kept comes back, with the agent’s behind it, still marked', async () => {
            slow();
            await works();
            changes.length = 0;
            give(kept);
            await tick();
            expect(row()).toEqual(['Plan', 'Terminal', 'Log']);
            expect(shown()).toEqual(['Plan']);
            expect(views.querySelectorAll('[data-mark="new"]')).toHaveLength(1);
            // The app kept the agent's alone a moment ago: it is told of the whole.
            expect(changes.map(({ open, by }) => [open.map((view) => view.type), by])).toEqual([[['document', 'terminal', 'log'], 'agent']]);
        });

        it('one it opened without a name is never taken for one that was kept', async () => {
            slow();
            views.open('terminal', { by: 'agent', data: 'its own' });
            const its = seen.get(`/${views.state.open[0]!.id}`)!;
            give({ open: [{ id: views.state.open[0]!.id, type: 'terminal', label: 'pnpm dev', data: 'mine' }], shown: 'terminal-1', visible: true });
            await tick();
            expect(views.state.open.map(({ data }) => data)).toEqual(['mine', 'its own']);
            expect([row(), shown(), its.destroyed]).toEqual([['pnpm dev', 'Terminal'], ['pnpm dev'], 0]);
            expect(changes.at(-1)!.open.map(({ data }) => data)).toEqual(['mine', 'its own']);
        });

        it('closed again before the answer: the app is told what is back', async () => {
            slow();
            views.open('log', { by: 'agent' });
            views.close('log');
            give(kept);
            await tick();
            expect(row()).toEqual(['Plan', 'Terminal']);
            expect(changes.at(-1)!.open.map((view) => view.type)).toEqual(['document', 'terminal']);
        });

        it('a conversation deleted meanwhile says nothing more, under no name either', async () => {
            views.conversation = 'x';
            slow();
            views.open('terminal', { by: 'agent' });
            await tick();
            views.forget('x');
            changes.length = 0;
            give(kept);
            await tick();
            expect([changes, row()]).toEqual([[], []]);
        });

        it('one that is both stays the one that lives, in its place, with what was kept of it', async () => {
            slow();
            views.open('terminal', { id: 'terminal-1', by: 'agent' });
            const mine = seen.get('/terminal-1')!;
            give({ open: [{ id: 'terminal-1', type: 'terminal', label: 'pnpm dev' }, { id: 'd', type: 'document' }], shown: 'd', visible: true });
            await tick();
            expect(row()).toEqual(['pnpm dev', 'Document']);
            expect(mine.destroyed).toBe(0);
            expect(mine.told.at(-1)!.title).toBe('pnpm dev');
        });

        it('the agent’s keeps its name when a kept one of another kind has it', async () => {
            slow();
            views.open('terminal', { id: 'd', by: 'agent' });
            give({ open: [{ id: 'd', type: 'document' }], shown: 'd', visible: true });
            await tick();
            expect(row()).toEqual(['Document', 'Terminal']);
            expect(shown()).toEqual(['Document']);
            expect(seen.get('/d')!.destroyed).toBe(0);
        });

        it('what the person went to look at meanwhile stays on screen', async () => {
            slow();
            await works();
            button.click();
            expect(shown()).toEqual(['Log']);
            give({ ...kept, visible: false });
            await tick();
            expect(row()).toEqual(['Plan', 'Terminal', 'Log']);
            expect(shown()).toEqual(['Log']);
            expect(views.visible).toBe(true);
        });

        it('nothing kept: the agent’s stays, and nothing more is said', async () => {
            slow();
            await works();
            changes.length = 0;
            give(null);
            await tick();
            expect(row()).toEqual(['Log']);
            expect(changes).toEqual([]);
        });
    });

    it('says what was not read, and goes on', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        views.restore = () => { throw new Error('disk'); };
        expect(error).toHaveBeenCalled();
        views.open('terminal');
        expect(row()).toEqual(['Terminal']);
        error.mockRestore();
    });

    it('keeps the views of a new one under its name, said before or after', () => {
        views.open('terminal');
        views.keepAs('one');
        expect(views.conversation).toBe('one');
        expect(row()).toEqual(['Terminal']);
        expect(changes.slice(-2).map(({ conversation, open }) => [conversation, open.length])).toEqual([[null, 0], ['one', 1]]);
        views.conversation = null;
        expect(row()).toEqual([]);
        views.open('changes');
        views.conversation = 'two';
        views.keepAs('two');
        expect(row()).toEqual(['Changes']);
        views.conversation = null;
        expect(row()).toEqual([]);
    });

    it('is told what changes in one that is not on screen, by its name', () => {
        views.conversation = 'one';
        views.open('terminal');
        const view = seen.get('one/terminal-1')!.told[0]!;
        views.conversation = 'two';
        view.update({ label: 'pnpm dev' });
        expect(changes.at(-1)).toMatchObject({ conversation: 'one', open: [{ label: 'pnpm dev' }] });
    });

    it('a conversation forgotten on screen is not asked for again: what was kept of it would come back alive', () => {
        const asked: (string | null)[] = [];
        views.conversation = 'one';
        views.open('terminal');
        views.restore = (id) => { asked.push(id); return { open: [{ type: 'terminal' }], shown: null, visible: true } as never; };
        asked.length = 0;
        seen.clear();
        views.forget('one');
        expect(row()).toEqual([]);
        expect(asked).toEqual([]);
        expect(seen.size).toBe(0);
        // Out of the archive, and opened again: it has what was kept of it.
        views.conversation = 'two';
        views.conversation = 'one';
        expect(asked).toEqual(['two', 'one']);
        expect(row()).toEqual(['Terminal']);
    });

    it('what is opened in a conversation already forgotten stays its own, and is not lost alive', () => {
        views.conversation = 'one';
        views.forget('one');
        views.open('terminal');
        const view = [...seen.values()].at(-1)!;
        views.conversation = 'two';
        expect(view.destroyed).toBe(0);
        views.conversation = 'one';
        expect(row()).toEqual(['Terminal']);
        views.forget('one');
        expect(view.destroyed).toBe(1);
    });

    it('goes with a conversation the manager deletes, or archives', async () => {
        const manager = new AparteConversationManager(memoryStore());
        await manager.init();
        const [one, two] = [await manager.createNew(), await manager.createNew()];
        aparteGlobalConfig.setConversationManager(manager);
        views.conversation = one.id;
        views.open('terminal');
        views.conversation = two.id;
        views.open('terminal');
        await manager.delete(one.id);
        expect(seen.get(`${one.id}/terminal-1`)!.destroyed).toBe(1);
        expect(seen.get(`${two.id}/terminal-1`)!.destroyed).toBe(0);
        await manager.archive(two.id);
        expect(seen.get(`${two.id}/terminal-1`)!.destroyed).toBe(1);
        aparteGlobalConfig.setConversationManager(undefined as never);
    });

    it('follows the chat, and keeps what was open before its first message', () => {
        let open: string | null = null;
        offerOpenConversation(chat, () => open);
        views.open('terminal');
        open = 'c1';
        say({ type: 'run-start' });
        expect(views.conversation).toBe('c1');
        expect(row()).toEqual(['Terminal']);
        expect([...seen.values()][0]!.destroyed).toBe(0);
        expect([...seen.values()][0]!.told.at(-1)!.conversation).toBe('c1');
        open = null;
        chat.dispatchEvent(new CustomEvent('aparte-reset-done'));
        expect(row()).toEqual([]);
        open = 'c1';
        chat.dispatchEvent(new CustomEvent('aparte-conversation-loaded'));
        expect(row()).toEqual(['Terminal']);
    });
});

describe('the agent at work beside a chat', () => {
    beforeEach(() => vi.useFakeTimers());
    const start = (toolCallId = 't1'): void => { say({ type: 'tool-start', toolCallId, name: 'run_command', input: {} }); vi.advanceTimersByTime(SETTLE_MS); };

    it('opens nothing on a hidden pane: a mark on its button, which says where', () => {
        start();
        expect(views.visible).toBe(false);
        expect(button.dataset['mark']).toBe('working');
        const words = button.querySelector('[data-aparte-views-mark]')!;
        expect(words.textContent).toBe('New: Log');
        expect((words as HTMLElement).hidden).toBe(false);
        say({ type: 'tool-resolved', toolCallId: 't1', result: '' });
        expect(button.dataset['mark']).toBe('new');
        // Its tab waits there.
        button.click();
        expect(row()).toEqual(['Log']);
        expect(button.dataset['mark']).toBeUndefined();
        expect(views.querySelector<HTMLElement>('.aparte-views__tab')!.dataset['mark']).toBeUndefined();
    });

    it('takes a place behind what is on screen, and moves nothing', () => {
        views.open('terminal');
        start();
        expect(row()).toEqual(['Terminal', 'Log']);
        expect(shown()).toEqual(['Terminal']);
        const mark = (): string | undefined => tab('Log').closest<HTMLElement>('.aparte-views__tab')!.dataset['mark'];
        expect(mark()).toBe('working');
        expect(changes.at(-1)!.by).toBe('agent');
        say({ type: 'tool-resolved', toolCallId: 't1', result: '' });
        expect(mark()).toBe('new');
        tab('Log').click();
        expect(mark()).toBeUndefined();
    });

    it('keeps the mark of a view on screen only while the call runs', () => {
        views.open('log');
        start();
        const mark = (): string | undefined => views.querySelector<HTMLElement>('.aparte-views__tab')!.dataset['mark'];
        expect(mark()).toBe('working');
        say({ type: 'tool-failed', toolCallId: 't1', error: 'x' });
        expect(mark()).toBeUndefined();
    });

    it('looks for the reply only when a call is concerned, and not with every word of it', () => {
        const look = vi.spyOn(chat, 'querySelector');
        for (let i = 0; i < 20; i++) say({ type: 'text', delta: 'word ' });
        say({ type: 'tool-output', toolCallId: 'unheard', delta: 'x' });
        expect(look).not.toHaveBeenCalled();
        start();
        expect(look).toHaveBeenCalled();
    });

    it('does nothing for a call that waits for a yes, nor for one refused, nor for a sub-agent', () => {
        say({ type: 'tool-start', toolCallId: 't1', name: 'run_command', input: {} });
        say({ type: 'tool-awaiting-approval', toolCallId: 't1', name: 'run_command', input: {} });
        vi.advanceTimersByTime(1000);
        expect(views.state.open).toEqual([]);
        say({ type: 'tool-rejected', toolCallId: 't1', reason: 'no' });
        say({ type: 'tool-start', toolCallId: 't2', name: 'run_command', input: {}, agentId: 'x' });
        vi.advanceTimersByTime(1000);
        expect(views.state.open).toEqual([]);
        say({ type: 'tool-start', toolCallId: 't3', name: 'run_command', input: {} });
        say({ type: 'tool-awaiting-approval', toolCallId: 't3', name: 'run_command', input: {} });
        say({ type: 'tool-approved', toolCallId: 't3' });
        expect(views.state.open).toHaveLength(1);
    });

    it('does not open again what the person closed', () => {
        views.open('terminal');
        start();
        cross('Log').click();
        start('t2');
        expect(row()).toEqual(['Terminal']);
        views.open('log');
        expect(row()).toEqual(['Terminal', 'Log']);
    });

    it('puts the tab in the conversation the call was made in, wherever the person is by then', () => {
        views.conversation = 'one';
        say({ type: 'tool-start', toolCallId: 't1', name: 'run_command', input: {}, queued: true });
        views.conversation = 'two';
        say({ type: 'tool-running', toolCallId: 't1' });
        vi.advanceTimersByTime(SETTLE_MS);
        expect(views.state.open).toEqual([]);
        expect(changes.at(-1)).toMatchObject({ conversation: 'one', by: 'agent' });
        views.conversation = 'one';
        expect(views.state.open).toHaveLength(1);
    });

    it('leaves the list of kinds where the person reads it', () => {
        button.click();
        start();
        expect(views.querySelector<HTMLElement>('.aparte-views__none')!.hidden).toBe(false);
        expect(row()).toEqual(['Log']);
        expect(shown()).toEqual([]);
        // And one Tab key reaches the row.
        expect(tab('Log').tabIndex).toBe(0);
        button.click();
        button.click();
        expect(shown()).toEqual(['Log']);
    });

    it('ends a call where it began, wherever the chat has gone, and all of them with the run', () => {
        views.conversation = 'one';
        start();
        start('t2');
        views.conversation = 'two';
        chat.replaceChildren();
        expect(button.dataset['mark']).toBeUndefined();
        say({ type: 'run-aborted' });
        views.conversation = 'one';
        expect(button.dataset['mark']).toBe('new');
    });
});

describe('what the conversation has to open', () => {
    const papers: Record<string, { id: string; label: string; data: unknown }[]> = {
        one: [{ id: 'paper:a', label: 'Pull request', data: { paper: 'a' } }, { id: 'paper:b', label: 'Notes', data: { paper: 'b' } }],
    };
    const items = vi.fn((conversation: string | null) => papers[conversation ?? ''] ?? []);
    const menu = async (): Promise<string[]> => {
        views.querySelector<HTMLButtonElement>('.aparte-views__add button')!.click();
        await tick();
        return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((el) => el.textContent!.trim());
    };
    const none = (): string[] => [...views.querySelectorAll<HTMLElement>('.aparte-views__none > :not([hidden])')].map((el) => el.textContent!.trim());
    beforeEach(() => { views.registerView(kind('paper', { listed: false, icon: 'file', items })); views.conversation = 'one'; });

    it('is listed after the kinds, under a heading, and opens on what it is', async () => {
        views.visible = true;
        expect(none().slice(-3)).toEqual(['In this conversation', 'Pull request', 'Notes']);
        views.open('terminal');
        expect((await menu()).slice(-2)).toEqual(['Pull request', 'Notes']);
        expect(document.querySelector('[role="menu"]')!.textContent).toContain('In this conversation');
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].at(-1)!.click();
        expect(row()).toEqual(['Terminal', 'Notes']);
        expect(views.state.open.at(-1)).toEqual({ id: 'paper:b', type: 'paper', label: 'Notes', data: { paper: 'b' } });
        // Again: one tab for each thing.
        await menu();
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].at(-1)!.click();
        expect(row()).toEqual(['Terminal', 'Notes']);
    });

    it('is asked for each conversation, again as the list opens and as the agent answers', async () => {
        views.conversation = 'two';
        views.visible = true;
        expect(none()).not.toContain('In this conversation');
        expect(items).toHaveBeenLastCalledWith('two');
        papers['two'] = [{ id: 'paper:c', label: 'Plan', data: null }];
        say({ type: 'tool-resolved', toolCallId: 'x', result: '' });
        await tick();
        expect(none().slice(-2)).toEqual(['In this conversation', 'Plan']);
        papers['two'] = [];
        views.open('terminal');
        expect(await menu()).not.toContain('Plan');
        // The reply ends under an open list: it stays open, with what is new.
        papers['two'] = [{ id: 'paper:c', label: 'Plan', data: null }];
        say({ type: 'run-done' });
        await tick();
        expect([...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent!.trim())).toContain('Plan');
        delete papers['two'];
    });
});

describe('a line of the chat that opens in a view', () => {
    const call = (name: string, input: Record<string, unknown> = {}) => ({ id: 's1', type: 'tool_call' as const, status: 'resolved' as const, toolCall: { id: 't1', name, input } });

    it('one that cannot be read keeps no other view from opening, and says so', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        views.registerView(kind('broken', { listed: false, items: () => { throw new Error('not read yet'); } }));
        views.open('terminal');
        expect(row()).toEqual(['Terminal']);
        expect(changes.at(-1)).toMatchObject({ open: [{ type: 'terminal' }] });
        expect(error.mock.calls.flat().join()).toContain('"broken"');
        error.mockRestore();
    });

    it('has an Open button for a tool a kind names, whoever else writes the line', async () => {
        const release = aparteGlobalConfig.registerToolLineProvider((segment) => (segment.toolCall.name === 'read_file' ? { label: 'Read', note: '12 lines' } : undefined));
        views.registerView(kind('file', { label: 'Files', opens: { read_file: (one) => (one.toolCall.input['path'] ? { id: `file:${String(one.toolCall.input['path'])}`, label: 'a.js' } : null) } }));
        const line = toolLineOf(call('read_file', { path: 'a.js' }), aparteGlobalConfig)!;
        expect(line).toMatchObject({ label: 'Read', note: '12 lines', open: { label: 'Open in Files' } });
        expect(toolLineOf(call('read_file'), aparteGlobalConfig)!.open).toBeUndefined();
        expect(toolLineOf(call('other', { path: 'a.js' }), aparteGlobalConfig)).toBeUndefined();
        const row = chat.appendChild(document.createElement('div'));
        line.open!.onOpen(row);
        line.open!.onOpen(row);
        expect(row.isConnected && views.visible).toBe(true);
        expect(views.state.open.map((view) => view.id)).toEqual(['file:a.js']);
        release();
        // Gone, it opens nothing any more.
        views.remove();
        expect(toolLineOf(call('read_file', { path: 'a.js' }), aparteGlobalConfig)).toBeUndefined();
    });
});

describe('the kinds an app tells of', () => {
    it('are told once for the page, before the pane is there or after', async () => {
        const back = registerView(kind('map'));
        await tick();
        views.open('map');
        expect(row()).toEqual(['Map']);
        const late = document.createElement('aparte-views') as AparteViews;
        document.body.append(late);
        late.open('map');
        expect(late.querySelector('.aparte-views__name button')!.textContent).toBe('Map');
        back();
        await tick();
        expect(row()).toEqual([]);
        expect(seen.get('/map-1')!.destroyed).toBe(1);
        // It waits for a kind of that name.
        registerView(kind('map', { label: 'Atlas' }));
        await tick();
        expect(row()).toEqual(['Atlas']);
        registerView(kind('map'))();
    });

    it('change under an open view, which stays as it is', async () => {
        const first = registerView(kind('map'));
        await tick();
        views.open('map');
        const mine = seen.get('/map-1')!;
        const second = registerView(kind('map', { label: 'Plan', hint: '2' }));
        first();
        await tick();
        expect(row()).toEqual(['Plan']);
        expect(mine.destroyed).toBe(0);
        second();
    });

    it('belong to the chat of a config, and to it alone', async () => {
        const config = new AparteConfig();
        attachConfig(chat, config);
        const back = registerView(kind('map'), config);
        // Heard once it is said anywhere that something moved.
        await tick();
        views.open('map');
        expect(row()).toEqual(['Map']);
        const other = document.createElement('aparte-views') as AparteViews;
        document.body.append(other);
        await tick();
        other.visible = true;
        expect(other.textContent).not.toContain('Map');
        back();
        detachConfig(chat);
    });

    it('let a view speak for itself: its name, a word on its tab, and its end', async () => {
        const back = registerView(kind('map'));
        await tick();
        views.conversation = 'one';
        views.open('map');
        const view = seen.get('one/map-1')!.told[0]!;
        view.update({ label: 'Lyon', badge: '3' });
        expect(row()).toEqual(['Lyon 3']);
        // The same functions, told again with every change: a framework compares them.
        expect(seen.get('one/map-1')!.told.at(-1)!.update).toBe(view.update);
        views.conversation = 'two';
        view.update({ label: 'Paris' });
        views.conversation = 'one';
        expect(row()).toEqual(['Paris 3']);
        views.conversation = 'two';
        view.close();
        expect(seen.get('one/map-1')!.destroyed).toBe(1);
        views.conversation = 'one';
        expect(row()).toEqual([]);
        back();
    });

    it('put the focus on what asks for it, else on the tab', async () => {
        const back = registerView(kind('form', { keys: 'Ctrl+M', mount: (host) => { host.innerHTML = '<input autofocus>'; return { update() {}, destroy() {} }; } }));
        await tick();
        press(document.body, 'm', { ctrlKey: true });
        expect(document.activeElement).toBe(views.querySelector('.aparte-views__view input'));
        back();
    });
});
