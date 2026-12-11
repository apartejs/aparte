/**
 * The surface model of A2UI v1.0 (a2ui.org/specification/v1.0-a2ui): the messages an agent sends,
 * read and applied into surfaces — components by id, and a data model the components bind to.
 * No DOM: drawing a surface is the app's (`setupA2ui`'s `render`), with its own components.
 */

/** The version of A2UI this package reads. A message of another version is skipped. */
export const A2UI_VERSION = '1.0';

/** The id of A2UI's basic catalog: what a surface that names no catalog of its own is drawn from. */
export const A2UI_BASIC_CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

/**
 * One component: its `id`, its type (`component`, `"Text"`, `"Button"`…) and the properties its
 * catalog gives it, as the agent sent them. A property may be a literal, a binding to the data
 * model (`{ "@path": "/user/name" }`) or a function call (`{ "@call": "…" }`): read it with
 * `resolveA2uiValue`.
 */
export interface A2uiComponent {
    id: string;
    component: string;
    [property: string]: unknown;
}

/** A surface: the components the agent sent, by id (the one with id `root` is the top), and its data model. */
export interface A2uiSurface {
    readonly id: string;
    /** The catalog its components come from, when the agent named one; else the basic catalog's. */
    catalogId?: string;
    readonly components: Map<string, A2uiComponent>;
    dataModel: unknown;
}

/** A message from the agent. Exactly one of the four keys is set; the others A2UI defines are skipped. */
export interface A2uiMessage {
    version: '1.0';
    createSurface?: {
        surfaceId: string;
        catalogId?: string;
        components?: A2uiComponent[];
        dataModel?: unknown;
        sendDataModel?: boolean;
    };
    updateComponents?: { surfaceId: string; components: A2uiComponent[] };
    /** `path` defaults to the whole model; `value: null` deletes what is at `path`. */
    updateDataModel?: { surfaceId: string; path?: string; value: unknown };
    deleteSurface?: { surfaceId: string };
}

/** A component to draw, with the scope its relative bindings read in (`''`: the data model's root). */
export interface A2uiChild {
    component: A2uiComponent;
    scope: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isMessage = (value: unknown): value is A2uiMessage => isObject(value) && value['version'] === A2UI_VERSION;

/**
 * The messages in `source`: one per line (JSONL, as A2UI streams them), a JSON array of them, or
 * one object. A line that does not parse, and a message of another version, are skipped.
 */
export function readA2uiMessages(source: string): A2uiMessage[] {
    const text = source.trim();
    if (!text) return [];
    try {
        const whole: unknown = JSON.parse(text);
        return (Array.isArray(whole) ? whole : [whole]).filter(isMessage);
    } catch {
        // Not one JSON value: one message per line.
    }
    const messages: A2uiMessage[] = [];
    for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
            const value: unknown = JSON.parse(line);
            if (isMessage(value)) messages.push(value);
        } catch {
            // A line that is not JSON says nothing the surface can use.
        }
    }
    return messages;
}

/**
 * Apply `messages` in order to `surfaces` (a new map when left out) and return it. A message for
 * a surface that does not exist does nothing; `createSurface` on an id that exists starts it again.
 */
export function applyA2uiMessages(messages: readonly A2uiMessage[], surfaces = new Map<string, A2uiSurface>()): Map<string, A2uiSurface> {
    // A model writes these: a message whose shape is wrong is skipped, never thrown on.
    const idOf = (body: unknown): string | undefined =>
        isObject(body) && typeof body['surfaceId'] === 'string' ? body['surfaceId'] : undefined;
    for (const message of messages) {
        const { createSurface, updateComponents, updateDataModel, deleteSurface } = message as unknown as Record<string, unknown>;
        if (createSurface !== undefined) {
            const surfaceId = idOf(createSurface);
            const { catalogId, components, dataModel } = (createSurface ?? {}) as Record<string, unknown>;
            if (!surfaceId || (components !== undefined && !Array.isArray(components))) continue;
            // The data model first, as the spec says: a component drawn at once reads it.
            surfaces.set(surfaceId, {
                id: surfaceId,
                ...(typeof catalogId === 'string' && catalogId ? { catalogId } : {}),
                components: new Map(((components ?? []) as unknown[]).filter(isComponent).map((c) => [c.id, c])),
                dataModel: isObject(dataModel) ? dataModel : {},
            });
        } else if (updateComponents !== undefined) {
            const surface = surfaces.get(idOf(updateComponents) ?? '');
            const components = (updateComponents as Record<string, unknown>)['components'];
            if (!surface || !Array.isArray(components)) continue;
            for (const component of components.filter(isComponent)) surface.components.set(component.id, component);
        } else if (updateDataModel !== undefined) {
            const surface = surfaces.get(idOf(updateDataModel) ?? '');
            const { path, value } = updateDataModel as Record<string, unknown>;
            if (!surface || (path !== undefined && typeof path !== 'string')) continue;
            surface.dataModel = setAt(surface.dataModel, tokens(path ?? '/'), value);
        } else if (deleteSurface !== undefined) {
            surfaces.delete(idOf(deleteSurface) ?? '');
        }
    }
    return surfaces;
}

function isComponent(value: unknown): value is A2uiComponent {
    return isObject(value) && typeof value['id'] === 'string' && typeof value['component'] === 'string';
}

/** A JSON Pointer's reference tokens (`/a~1b/0` → `['a/b', '0']`); `''` and `/` are the root. */
function tokens(pointer: string): string[] {
    if (pointer === '' || pointer === '/') return [];
    return pointer.replace(/^\//, '').split('/').map((t) => t.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** A path read in a scope: an absolute one as it is, a relative one under the scope. */
function inScope(path: string, scope: string): string {
    if (path.startsWith('/')) return path;
    const base = scope === '/' ? '' : scope;
    return path ? `${base}/${path}` : base;
}

/*
 * The data model is written by a model, so a path is read as data, never as a way into the
 * page's objects: `__proto__`, `prototype` and `constructor` lead nowhere, an object is read
 * by its own properties only, and an array by an index no further than one past its end — an
 * update at `/items/4294967294` would otherwise make a list of four billion empty items, and
 * the tab would freeze drawing it.
 */
const UNSAFE = new Set(['__proto__', 'prototype', 'constructor']);
const own = Object.prototype.hasOwnProperty;

/** An array index from a token: digits only, and at most `limit`. */
function indexOf(token: string, limit: number): number | undefined {
    if (!/^\d+$/.test(token)) return undefined;
    const index = Number(token);
    return index <= limit ? index : undefined;
}

/** What `container` holds under `token`, its own and nothing inherited. */
function childOf(container: unknown, token: string): unknown {
    if (Array.isArray(container)) {
        const index = indexOf(token, container.length - 1);
        return index === undefined ? undefined : container[index];
    }
    return isObject(container) && own.call(container, token) ? container[token] : undefined;
}

function getAt(model: unknown, path: string[]): unknown {
    if (path.some((token) => UNSAFE.has(token))) return undefined;
    let at: unknown = model;
    for (const token of path) {
        at = childOf(at, token);
        if (at === undefined) return undefined;
    }
    return at;
}

/** Upsert `value` at `path` (what is missing on the way is created), `null` deletes; returns the model. */
function setAt(model: unknown, path: string[], value: unknown): unknown {
    if (path.some((token) => UNSAFE.has(token))) return model;
    if (path.length === 0) return value === null ? {} : value;
    let at: unknown = model;
    if (!isObject(at) && !Array.isArray(at)) at = model = {};
    for (const token of path.slice(0, -1)) {
        let next = childOf(at, token);
        if (!isObject(next) && !Array.isArray(next)) {
            if (value === null) return model;
            next = {};
            if (!put(at, token, next)) return model;
        }
        at = next;
    }
    const last = path[path.length - 1]!;
    if (value !== null) {
        put(at, last, value);
    } else if (Array.isArray(at)) {
        const index = indexOf(last, at.length - 1);
        if (index !== undefined) at.splice(index, 1);
    } else if (own.call(at, last)) {
        delete (at as Record<string, unknown>)[last];
    }
    return model;
}

/** Write `value` under `token`: in an array, at an index up to one past its end. Says whether it did. */
function put(container: unknown, token: string, value: unknown): boolean {
    if (Array.isArray(container)) {
        const index = indexOf(token, container.length);
        if (index === undefined) return false;
        container[index] = value;
        return true;
    }
    (container as Record<string, unknown>)[token] = value;
    return true;
}

/**
 * What a property says, read against the surface's data model: a literal is itself; a binding
 * `{ "@path": "/a/b" }` is what the model holds there — a path without a leading `/` reads in
 * `scope`, the item a template is drawing; `{ "@call": "@index" }` is that item's position (plus
 * `args.offset`). Any other function call belongs to a catalog this package does not ship, and is
 * `undefined`, as is a path that leads nowhere.
 */
export function resolveA2uiValue(surface: A2uiSurface, value: unknown, scope = ''): unknown {
    if (!isObject(value)) return value;
    if (typeof value['@path'] === 'string') return getAt(surface.dataModel, tokens(inScope(value['@path'], scope)));
    if (typeof value['@call'] === 'string') {
        if (value['@call'] !== '@index') return undefined;
        const last = tokens(scope).at(-1);
        if (last === undefined || !/^\d+$/.test(last)) return undefined;
        const offset = isObject(value['args']) && typeof value['args']['offset'] === 'number' ? value['args']['offset'] : 0;
        return Number(last) + offset;
    }
    return value;
}

/**
 * Write `value` into the data model through `binding`, a property that binds (`{ "@path": … }`) —
 * a field the person typed in. A property that does not bind is left alone. Nothing is redrawn.
 */
export function writeA2uiValue(surface: A2uiSurface, binding: unknown, value: unknown, scope = ''): void {
    if (!isObject(binding) || typeof binding['@path'] !== 'string') return;
    surface.dataModel = setAt(surface.dataModel, tokens(inScope(binding['@path'], scope)), value);
}

/**
 * The components to draw inside `component`, each with its scope: its `children` (a list of ids,
 * or a template `{ componentId, path }` drawn once per item of the array at `path`) or its one
 * `child`. A reference to a component the surface does not have is skipped.
 */
export function a2uiChildren(surface: A2uiSurface, component: A2uiComponent, scope = ''): A2uiChild[] {
    const { children, child } = component;
    if (Array.isArray(children)) {
        return children.flatMap((id) => {
            const found = typeof id === 'string' ? surface.components.get(id) : undefined;
            return found ? [{ component: found, scope }] : [];
        });
    }
    if (isObject(children) && typeof children['componentId'] === 'string' && typeof children['path'] === 'string') {
        const template = surface.components.get(children['componentId']);
        const base = inScope(children['path'], scope);
        const items = getAt(surface.dataModel, tokens(base));
        if (!template || !Array.isArray(items)) return [];
        const root = base === '/' ? '' : base;
        return items.map((_, index) => ({ component: template, scope: `${root}/${index}` }));
    }
    if (typeof child === 'string') {
        const found = surface.components.get(child);
        return found ? [{ component: found, scope }] : [];
    }
    return [];
}
