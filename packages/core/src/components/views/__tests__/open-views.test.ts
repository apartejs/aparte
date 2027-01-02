import { describe, expect, it } from 'vitest';
import { OpenViews } from '../open-views.js';

/** The kinds the tests open: two that may be open several times, one that may not. */
const kinds: Record<string, { label: string; unique?: boolean }> = {
    terminal: { label: 'Terminal' },
    file: { label: 'Files' },
    changes: { label: 'Changes', unique: true },
};
const make = (): OpenViews => new OpenViews((type) => kinds[type] ?? null);
const titles = (views: OpenViews): string[] => views.open.map((view) => views.titleOf(view));

describe('the views open beside a chat', () => {
    it('starts with nothing, out of sight', () => {
        expect(make().state).toEqual({ open: [], shown: null, visible: false });
    });

    it('opens a kind as many times as it is asked for, each with a name of its own', () => {
        const views = make();
        const [first, second] = [views.add('terminal'), views.add('terminal')];
        expect(first.id).not.toBe(second.id);
        expect(titles(views)).toEqual(['Terminal', 'Terminal 2']);
        expect(views.shown).toBe(second.id);
    });

    it('gives the smallest number that is free, and never renames a tab that stays', () => {
        const views = make();
        const first = views.add('terminal');
        views.add('terminal');
        views.add('terminal');
        views.remove(first.id);
        expect(titles(views)).toEqual(['Terminal 2', 'Terminal 3']);
        views.add('terminal');
        expect(titles(views)).toEqual(['Terminal 2', 'Terminal 3', 'Terminal']);
        // A view that comes back under a number that was closed is another view.
        expect(views.open.map((view) => view.id)).not.toContain(first.id);
    });

    it('goes back to a kind that opens once', () => {
        const views = make();
        const changes = views.add('changes');
        views.add('terminal');
        expect(views.add('changes')).toBe(views.find(changes.id));
        expect(views.shown).toBe(changes.id);
        expect(titles(views)).toEqual(['Changes', 'Terminal']);
    });

    it('goes back to a thing already open, and takes what is new about it', () => {
        const views = make();
        views.add('file', { id: 'file:a', label: 'a.js', data: { line: 1 } });
        views.add('file', { id: 'file:b', label: 'b.js' });
        views.add('file', { id: 'file:a', data: { line: 9 } });
        expect(titles(views)).toEqual(['a.js', 'b.js']);
        expect(views.shown).toBe('file:a');
        expect(views.find('file:a')!.data).toEqual({ line: 9 });
    });

    it('never shows the same name twice, whoever chose it', () => {
        const views = make();
        views.add('file', { id: 'x', label: 'index.js' });
        views.add('file', { id: 'y', label: 'index.js' });
        views.add('file', { id: 'z', label: 'main.js' });
        expect(titles(views)).toEqual(['index.js', 'index.js 2', 'main.js']);
        views.change('z', { label: 'index.js' });
        expect(titles(views)).toEqual(['index.js', 'index.js 2', 'index.js 3']);
        views.change('y', { label: 'other.js' });
        expect(titles(views)).toEqual(['index.js', 'other.js', 'index.js 3']);
        // The same name again is not a new one.
        views.change('z', { label: 'index.js' });
        expect(titles(views)).toEqual(['index.js', 'other.js', 'index.js 3']);
    });

    it('puts what comes by itself behind what is looked at, and shows it when there is nothing', () => {
        const views = make();
        const log = views.add('changes', {}, true);
        expect(views.shown).toBe(log.id);
        const terminal = views.add('terminal');
        views.remove(log.id);
        views.add('changes', {}, true);
        expect(views.shown).toBe(terminal.id);
        expect(titles(views)).toEqual(['Terminal', 'Changes']);
    });

    it('leaves the list of kinds on screen when something comes by itself', () => {
        const views = make();
        views.visible = true;
        views.add('changes', {}, true);
        expect(views.current).toBeNull();
        expect(titles(views)).toEqual(['Changes']);
    });

    it('gives another kind another view under the same id, and finds it again', () => {
        const views = make();
        views.add('file', { id: 'terminal', label: 'terminal' });
        const mine = views.add('terminal', { id: 'terminal' });
        expect(mine.type).toBe('terminal');
        expect(views.open).toHaveLength(2);
        expect(views.add('terminal', { id: 'terminal' }).id).toBe(mine.id);
        expect(views.open).toHaveLength(2);
    });

    it('shows the neighbour of the one that closes: the next, else the last', () => {
        const views = make();
        const [a, b, c] = [views.add('terminal'), views.add('terminal'), views.add('terminal')];
        views.shown = b.id;
        views.remove(b.id);
        expect(views.shown).toBe(c.id);
        views.remove(c.id);
        expect(views.shown).toBe(a.id);
        views.remove(a.id);
        expect(views.shown).toBeNull();
    });

    it('keeps the one shown when another closes', () => {
        const views = make();
        const [a, b] = [views.add('terminal'), views.add('terminal')];
        views.remove(a.id);
        expect(views.shown).toBe(b.id);
        expect(views.remove('nothing')).toBe(false);
    });

    it('knows the last one looked at of a kind', () => {
        const views = make();
        const [a, b] = [views.add('terminal'), views.add('terminal')];
        views.shown = a.id;
        views.add('changes');
        expect(views.lastOf('terminal')).toBe(a.id);
        views.remove(a.id);
        expect(views.lastOf('terminal')).toBe(b.id);
        expect(views.lastOf('file')).toBeNull();
    });

    it('comes back from its state, names and numbers as they were', () => {
        const views = make();
        const first = views.add('terminal');
        views.add('terminal');
        views.add('file', { id: 'file:a', label: 'a.js', data: { path: 'a.js' } });
        views.remove(first.id);
        views.visible = true;
        const saved = JSON.parse(JSON.stringify(views.state)) as typeof views.state;
        const back = make();
        back.state = saved;
        expect(titles(back)).toEqual(['Terminal 2', 'a.js']);
        expect(back.state).toEqual(saved);
        // The next one takes no id that is there.
        const next = back.add('terminal');
        expect(new Set(back.open.map((view) => view.id)).size).toBe(3);
        expect(back.titleOf(next)).toBe('Terminal');
    });

    it('takes a state somebody wrote by hand, and leaves out what is not a view', () => {
        const views = make();
        views.state = { open: [{ type: 'terminal' }, { type: 'terminal' }, null, { id: 'x' }], shown: 'gone', visible: true } as never;
        expect(titles(views)).toEqual(['Terminal', 'Terminal 2']);
        expect(views.shown).toBe(views.open[0]!.id);
        views.state = null as never;
        expect(views.state).toEqual({ open: [], shown: null, visible: false });
    });

    it('takes the name of an icon from a state, never a drawing: that one is markup', () => {
        const views = make();
        views.add('file', { id: 'mine', icon: '<svg></svg>' });
        expect(views.find('mine')!.icon).toBe('<svg></svg>'); // the app's own, as it opens it
        views.state = { open: [
            { type: 'terminal', id: 'a', icon: 'terminal' }, { type: 'terminal', id: 'b', icon: '<img src=x onerror=alert(1)>' },
            { type: 'terminal', id: 'c', icon: ' <b>' }, { type: 'terminal', id: 'd', icon: { toString: () => '<b>' } },
        ], shown: null, visible: true } as never;
        expect(views.open.map((view) => view.icon)).toEqual(['terminal', undefined, undefined, undefined]);
    });

    it('keeps a view whose kind nobody has told yet, and shows it once it is there', () => {
        const late: Record<string, { label: string }> = {};
        const views = new OpenViews((type) => late[type] ?? null);
        views.state = { open: [{ id: 'terminal-1', type: 'terminal' }], shown: 'terminal-1', visible: true };
        expect(views.ready).toEqual([]);
        expect(views.current).toBeNull();
        expect(views.state.open).toHaveLength(1);
        late['terminal'] = { label: 'Terminal' };
        expect(views.ready).toHaveLength(1);
        expect(views.current?.id).toBe('terminal-1');
    });
});
