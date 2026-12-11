/**
 * The surface model: A2UI v1.0 messages read and applied, values resolved against the data
 * model, children expanded — the part of A2UI that is the spec's, before any drawing, which is
 * the app's. The examples are the spec's own (a2ui.org/specification/v1.0-a2ui).
 */
import { describe, it, expect } from 'vitest';
import {
    a2uiChildren, applyA2uiMessages, readA2uiMessages, resolveA2uiValue, writeA2uiValue,
    type A2uiMessage, type A2uiSurface,
} from '../surface.js';

const create = (extra: Record<string, unknown> = {}): A2uiMessage => ({
    version: '1.0',
    createSurface: {
        surfaceId: 's1',
        components: [
            { id: 'root', component: 'Column', children: ['title', 'list'] },
            { id: 'title', component: 'Text', text: { '@path': '/title' } },
            { id: 'list', component: 'List', children: { path: '/employees', componentId: 'card' } },
            { id: 'card', component: 'Column', children: ['name'] },
            { id: 'name', component: 'Text', text: { '@path': 'name' } },
        ],
        dataModel: { title: 'Team', employees: [{ name: 'Ada' }, { name: 'Grace' }] },
        ...extra,
    },
} as A2uiMessage);

const surfaceOf = (messages: A2uiMessage[]): A2uiSurface => applyA2uiMessages(messages).get('s1')!;

describe('reading messages', () => {
    it('reads one message per line, a JSON array, or one object', () => {
        const one = { version: '1.0', deleteSurface: { surfaceId: 's1' } };
        expect(readA2uiMessages(`${JSON.stringify(one)}\n\n${JSON.stringify(one)}\n`)).toHaveLength(2);
        expect(readA2uiMessages(JSON.stringify([one, one, one]))).toHaveLength(3);
        expect(readA2uiMessages(JSON.stringify(one, null, 2))).toEqual([one]);
    });

    it('skips a line it cannot read, and a message of another version', () => {
        const ok = { version: '1.0', deleteSurface: { surfaceId: 's1' } };
        const text = [JSON.stringify(ok), '{ not json', JSON.stringify({ version: '0.9', deleteSurface: { surfaceId: 's1' } })].join('\n');
        expect(readA2uiMessages(text)).toEqual([ok]);
    });
});

describe('applying messages', () => {
    it('createSurface holds its components by id, its data model and its catalog', () => {
        const surface = surfaceOf([create({ catalogId: 'https://example.com/catalog.json' })]);
        expect(surface.id).toBe('s1');
        expect(surface.catalogId).toBe('https://example.com/catalog.json');
        expect(surface.components.get('root')?.component).toBe('Column');
        expect(surface.dataModel).toEqual({ title: 'Team', employees: [{ name: 'Ada' }, { name: 'Grace' }] });
    });

    it('updateComponents replaces a component by id and adds new ones', () => {
        const surface = surfaceOf([create(), { version: '1.0', updateComponents: { surfaceId: 's1', components: [
            { id: 'title', component: 'Text', text: 'Renamed' },
            { id: 'extra', component: 'Divider' },
        ] } } as A2uiMessage]);
        expect(surface.components.get('title')).toEqual({ id: 'title', component: 'Text', text: 'Renamed' });
        expect(surface.components.get('extra')?.component).toBe('Divider');
        expect(surface.components.get('root')?.component).toBe('Column');
    });

    it('updateDataModel sets at a path, creates what is missing, deletes with null, and replaces the whole model without a path', () => {
        const update = (path: string | undefined, value: unknown) =>
            ({ version: '1.0', updateDataModel: { surfaceId: 's1', ...(path !== undefined ? { path } : {}), value } }) as A2uiMessage;
        const surface = surfaceOf([create(), update('/title', 'Crew'), update('/form/email', 'jane@example.com'), update('/employees/1', null)]);
        expect(surface.dataModel).toEqual({ title: 'Crew', form: { email: 'jane@example.com' }, employees: [{ name: 'Ada' }] });
        expect(surfaceOf([create(), update(undefined, { fresh: true })]).dataModel).toEqual({ fresh: true });
    });

    it('deleteSurface takes the surface away, and a message for a surface never created does nothing', () => {
        const surfaces = applyA2uiMessages([
            create(),
            { version: '1.0', deleteSurface: { surfaceId: 's1' } } as A2uiMessage,
            { version: '1.0', updateComponents: { surfaceId: 'ghost', components: [] } } as A2uiMessage,
        ]);
        expect(surfaces.size).toBe(0);
    });
});

describe('values', () => {
    const surface = surfaceOf([create()]);

    it('a literal is itself, and an absolute path reads the data model', () => {
        expect(resolveA2uiValue(surface, 'Hello')).toBe('Hello');
        expect(resolveA2uiValue(surface, 3)).toBe(3);
        expect(resolveA2uiValue(surface, { '@path': '/title' })).toBe('Team');
        expect(resolveA2uiValue(surface, { '@path': '/employees/1/name' })).toBe('Grace');
        expect(resolveA2uiValue(surface, { '@path': '/' })).toBe(surface.dataModel);
    });

    it('a relative path reads inside the scope, and a path that leads nowhere is undefined', () => {
        expect(resolveA2uiValue(surface, { '@path': 'name' }, '/employees/0')).toBe('Ada');
        expect(resolveA2uiValue(surface, { '@path': '/title' }, '/employees/0')).toBe('Team');
        expect(resolveA2uiValue(surface, { '@path': '/missing/deep' })).toBeUndefined();
    });

    it('@index is the position in a template, and another function call is undefined', () => {
        expect(resolveA2uiValue(surface, { '@call': '@index' }, '/employees/1')).toBe(1);
        expect(resolveA2uiValue(surface, { '@call': '@index', args: { offset: 1 } }, '/employees/1')).toBe(2);
        expect(resolveA2uiValue(surface, { '@call': 'formatDate', args: { value: '2026' } })).toBeUndefined();
    });

    it('JSON Pointer escapes are read', () => {
        const odd = surfaceOf([{ version: '1.0', createSurface: { surfaceId: 's1', components: [], dataModel: { 'a/b': { 'c~d': 1 } } } } as A2uiMessage]);
        expect(resolveA2uiValue(odd, { '@path': '/a~1b/c~0d' })).toBe(1);
    });

    it('writes through a binding, in its scope, and ignores a value that is not one', () => {
        const form = surfaceOf([create()]);
        writeA2uiValue(form, { '@path': '/form/email' }, 'jane@example.com');
        writeA2uiValue(form, { '@path': 'name' }, 'Ada L.', '/employees/0');
        writeA2uiValue(form, 'a literal', 'ignored');
        expect(form.dataModel).toMatchObject({ form: { email: 'jane@example.com' }, employees: [{ name: 'Ada L.' }, { name: 'Grace' }] });
    });
});

describe('children', () => {
    const surface = surfaceOf([create()]);
    const ids = (list: ReturnType<typeof a2uiChildren>) => list.map(({ component, scope }) => `${component.id}@${scope}`);

    it('a list of ids keeps the scope it is in', () => {
        expect(ids(a2uiChildren(surface, surface.components.get('root')!))).toEqual(['title@', 'list@']);
        expect(ids(a2uiChildren(surface, surface.components.get('card')!, '/employees/1'))).toEqual(['name@/employees/1']);
    });

    it('a template gives its component once per item of the array, each in its own scope', () => {
        expect(ids(a2uiChildren(surface, surface.components.get('list')!))).toEqual(['card@/employees/0', 'card@/employees/1']);
    });

    it('a template path is relative inside a scope, and one that is not an array gives nothing', () => {
        const nested = surfaceOf([{ version: '1.0', createSurface: { surfaceId: 's1', components: [
            { id: 'root', component: 'List', children: { path: 'tags', componentId: 'tag' } },
            { id: 'tag', component: 'Text', text: { '@path': '' } },
        ], dataModel: { tags: ['a', 'b'], title: 'x' } } } as A2uiMessage]);
        expect(ids(a2uiChildren(nested, nested.components.get('root')!, ''))).toEqual(['tag@/tags/0', 'tag@/tags/1']);
        const notArray = { id: 'x', component: 'List', children: { path: '/title', componentId: 'tag' } };
        expect(a2uiChildren(nested, notArray)).toEqual([]);
    });

    it('child is the one child of a Card or a Button, and a missing reference is skipped', () => {
        const card = { id: 'c', component: 'Card', child: 'title' };
        expect(ids(a2uiChildren(surface, card))).toEqual(['title@']);
        expect(a2uiChildren(surface, { id: 'r', component: 'Row', children: ['nowhere', 'title'] }).map((c) => c.component.id)).toEqual(['title']);
        expect(a2uiChildren(surface, { id: 't', component: 'Text', text: 'x' })).toEqual([]);
    });
});

describe('what a model may send', () => {
    const update = (path: string, value: unknown): A2uiMessage => ({ version: '1.0', updateDataModel: { surfaceId: 's1', path, value } } as A2uiMessage);

    it('cannot reach the page\'s objects through a path: __proto__, prototype and constructor lead nowhere', () => {
        const surface = surfaceOf([
            create(),
            update('/__proto__/polluted', 'yes'),
            update('/title/constructor/prototype/polluted', 'yes'),
            update('/__proto__/hasOwnProperty', null),
        ]);
        writeA2uiValue(surface, { '@path': '/__proto__/typed' }, 'yes');
        writeA2uiValue(surface, { '@path': 'constructor/prototype/typed' }, 'yes', '/employees/0');
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(({} as Record<string, unknown>)['typed']).toBeUndefined();
        expect(typeof Object.prototype.hasOwnProperty).toBe('function');
        expect(resolveA2uiValue(surface, { '@path': '/title/constructor' })).toBeUndefined();
        expect(resolveA2uiValue(surface, { '@path': '/toString' })).toBeUndefined();
        expect(resolveA2uiValue(surface, { '@path': '/title' })).toBe('Team');
    });

    it('cannot make a list longer than one past its end: an index far out is not written', () => {
        const surface = surfaceOf([create(), update('/employees/4294967294', { name: 'Far' }), update('/employees/2', { name: 'Linus' })]);
        const employees = (surface.dataModel as Record<string, unknown>)['employees'] as unknown[];
        expect(employees).toHaveLength(3);
        expect(employees[2]).toEqual({ name: 'Linus' });
        expect(a2uiChildren(surface, surface.components.get('list')!)).toHaveLength(3);
    });

    it('skips a message whose shape is wrong instead of throwing: components as an object, a path that is not a string', () => {
        const messages = [
            { version: '1.0', createSurface: { surfaceId: 's1', components: { root: { component: 'Text' } } } },
            create({ surfaceId: 's2' }),
            { version: '1.0', updateComponents: { surfaceId: 's2', components: 'root' } },
            { version: '1.0', updateDataModel: { surfaceId: 's2', path: 7, value: 'x' } },
            { version: '1.0', createSurface: null },
        ] as unknown as A2uiMessage[];
        const surfaces = applyA2uiMessages(messages);
        expect([...surfaces.keys()]).toEqual(['s2']);
        expect((surfaces.get('s2')!.dataModel as Record<string, unknown>)['title']).toBe('Team');
    });
});
