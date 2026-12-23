/**
 * `@aparte/react/kit`: a kit made of React components.
 *
 *     aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'mine', roles: { button: MyButton } }));
 *
 * Core mounts a role in a box anywhere under the chat; React draws it there through a portal,
 * from the place the nearest wrapper lends (`internal/outlet.ts`), so a component of the kit
 * reads the app's own contexts. Its own entry: an app without such a kit does not load it.
 */
import {
    Component, Suspense, createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState,
    type ComponentType, type ReactElement, type ReactNode,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { AparteKit, Role, RoleMount, RoleProps, RoleSlot } from '@aparte/core/kit';
import { defineKit as defineMountedKit } from '@aparte/core/kit';
import { LENT, OUTLET, type Outlet } from './internal/outlet.js';

/** What a component of the kit receives; a dialog's `content` is a node to place. */
export type KitProps<R extends Role> = RoleProps<ReactNode>[R];

interface ReactKit {
    /** The contract this file was written for: write the number, do not import it. */
    contract: number;
    /** For the warnings of development. */
    name: string;
    /** One component a role. A role left out is the browser's element. */
    roles: { [R in Role]?: ComponentType<KitProps<R>> };
    /** The classes of the few buttons, menus and dialogs core keeps drawing itself. */
    classes?: AparteKit['classes'];
}

/** A place that holds roles: a wrapper, or a dialog whose content has some. */
class Spot {
    readonly kids = new Set<Entry>();
    list: readonly Entry[] = [];
    readonly readers = new Set<() => void>();
}

let keys = 0;
/** One role on the screen. */
class Entry extends Spot {
    readonly key = ++keys;
    /** React's own element in core's box: core can move the box, and React removes only what is its own. */
    readonly host = document.createElement('div');
    home: Spot | null = null;
    drawn = false;
    left = false;
    constructor(readonly kit: ReactKit, readonly slot: RoleSlot, public props: RoleProps<HTMLElement>[Role]) { super(); }
}

const entries = new WeakMap<RoleSlot, Entry>();
const spots = new WeakMap<Outlet, Spot>();
let alone: Outlet | null = null;
/** For a chat no React wrapper holds (a tag written by hand): a tree of our own, without the app's contexts. */
function ownTree(): Outlet {
    if (!alone) {
        const root = createRoot(document.createElement('div'), { identifierPrefix: 'aparte' });
        alone = (drawn) => root.render(drawn);
    }
    return alone;
}

/** Drawn in a tree of our own. A wrapper React shows later (`<Activity>`) lends its place then. */
const strays = new Set<Entry>();
(((globalThis as Record<symbol, unknown>)[LENT] ??= new Set()) as Set<() => void>).add(() => {
    for (const entry of [...strays]) {
        if (entry.left || !entry.slot.outlet) continue;
        strays.delete(entry);
        entry.home!.kids.delete(entry);
        touch(entry.home!);
        entry.home = null;
        touch(entry);
    }
});

/** The dialog around it, else the nearest wrapper, else a tree of our own. */
function homeOf(entry: Entry): Spot {
    const { slot } = entry;
    const around = slot.parent && entries.get(slot.parent);
    if (around) return around;
    const lent = slot.outlet as Outlet | null;
    if (!lent) strays.add(entry);
    const draw = lent ?? ownTree();
    let spot = spots.get(draw);
    if (!spot) {
        spots.set(draw, (spot = new Spot()));
        draw(<Slots of={spot} />);
    }
    return spot;
}

// Told once per microtask, never in the caller's turn: core may be inside a render of the app, and
// a wrapper lends its place a moment after its element came to the page.
const changed = new Set<Spot>();
function flush(): void {
    const all = [...changed];
    changed.clear();
    for (const spot of all) {
        if (spot instanceof Entry && !spot.home && !spot.left) {
            spot.home = homeOf(spot);
            spot.home.kids.add(spot);
            all.push(spot.home);
        }
        spot.list = [...spot.kids];
        for (const read of [...spot.readers]) read();
    }
}
function touch(spot: Spot): void {
    if (changed.size === 0) queueMicrotask(flush);
    changed.add(spot);
}

/** The kit `config.setKit()` takes, made of React components. */
export function defineKit(kit: ReactKit): AparteKit {
    const mount: RoleMount<Role> = (box, props, slot) => {
        const entry = new Entry(kit, slot, props);
        entries.set(slot, entry);
        entry.host.style.display = 'contents';
        box.append(entry.host);
        touch(entry);
        return {
            update(next) {
                entry.props = next;
                touch(entry);
                // The choice acts right after this call: a library that keeps the focus in its menu
                // must have let go of it, or a copy made then copies nothing.
                if (entry.drawn && slot.picked) flushSync(flush);
            },
            // Out of sight now; what floats leaves with React's next commit, and `gone` says when.
            destroy() {
                entry.host.remove();
                entry.left = true;
                strays.delete(entry);
                if (entry.home) {
                    entry.home.kids.delete(entry);
                    touch(entry.home);
                }
                if (!entry.drawn) slot.gone();
            },
        };
    };
    const roles = Object.fromEntries(Object.keys(kit.roles).map((role) => [role, mount])) as AparteKit['roles'];
    return defineMountedKit({
        contract: kit.contract, name: kit.name, roles, outlet: OUTLET, ...(kit.classes ? { classes: kit.classes } : {}),
    });
}

/** A state of its own, not `useSyncExternalStore`: that one makes every transition of the app synchronous. */
function useSpot<T>(spot: Spot, get: () => T): T {
    const [value, set] = useState(get);
    useLayoutEffect(() => {
        const read = (): void => set(get);
        read();
        spot.readers.add(read);
        return () => { spot.readers.delete(read); };
    }, [spot]);
    return value;
}

const Here = createContext<Entry | null>(null);
function useEntry(): Entry {
    const entry = useContext(Here);
    if (!entry) throw new Error('[aparte] useRoleSlot() and useText() are for a component of a kit, drawn by the chat');
    return entry;
}

/** What core gives the role being drawn: `layer` to float in, `dir`, `icon(name)`. */
export const useRoleSlot = (): RoleSlot => useEntry().slot;

function Slots({ of }: { of: Spot }): ReactElement {
    return <>{useSpot(of, () => of.list).map((entry) => <RoleView key={entry.key} entry={entry} />)}</>;
}

const RoleView = memo(function RoleView({ entry }: { entry: Entry }) {
    const { kit, slot } = entry;
    const props = useSpot(entry, () => entry.props) as RoleProps<HTMLElement>[Role] & { content?: HTMLElement | null };
    const Drawn = kit.roles[slot.role] as ComponentType<object>;
    useEffect(() => {
        entry.drawn = true;
        return () => {
            entry.drawn = false;
            if (entry.left) slot.gone();
        };
    }, [entry, slot]);
    const content = props.content ? { content: <Content node={props.content} /> } : null;
    return createPortal(
        <Here.Provider value={entry}>
            <Guard failed={slot.failed}>
                <Suspense fallback={null}>
                    <Drawn {...props} {...content} />
                    <Ready slot={slot} of={props} />
                </Suspense>
            </Guard>
        </Here.Provider>,
        entry.host,
    );
});

/**
 * Beside the component, inside the Suspense: it speaks when the component is really there. A
 * microtask later, because a library settles its own parts (the tab stop of a row) in the
 * renders its layout effects ask for.
 */
function Ready({ slot, of }: { slot: RoleSlot; of: unknown }): null {
    useLayoutEffect(() => { queueMicrotask(() => slot.ready()); }, [slot, of]);
    return null;
}

/** An error thrown while drawing leaves the browser's element in its place; one thrown in a click does not come here. */
class Guard extends Component<{ children: ReactNode; failed(error: unknown): void }, { failed: boolean }> {
    override state = { failed: false };
    static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
    override componentDidCatch(error: unknown): void { this.props.failed(error); }
    override render(): ReactNode { return this.state.failed ? null : this.props.children; }
}

/** A dialog's content is core's element; the roles in it are drawn in the dialog's own React tree. */
function Content({ node }: { node: HTMLElement }): ReactElement {
    const entry = useEntry();
    const place = useRef<HTMLDivElement>(null);
    // At each drawing: core takes its element back each time the dialog closes.
    useLayoutEffect(() => {
        if (node.parentNode === place.current || !(entry.props as KitProps<'dialog'>).open) return;
        place.current!.append(node);
        queueMicrotask(() => entry.slot.ready());
    });
    return <><div ref={place} style={{ display: 'contents' }} /><Slots of={entry} /></>;
}

/**
 * The text of a `field`: the component's own state, so typing never waits for a render of core.
 * What core pushes wins, unless it was said before the last keystroke.
 */
export function useText(props: Pick<KitProps<'field'>, 'value' | 'onValue'>): [text: string, type: (text: string) => void] {
    const entry = useEntry();
    const [text, set] = useState(props.value);
    const known = useRef<unknown>(entry.props);
    useLayoutEffect(() => {
        if (known.current === entry.props) return;
        known.current = entry.props;
        set((entry.props as KitProps<'field'>).value);
    });
    return [text, (next) => {
        known.current = entry.props;
        set(next);
        props.onValue(next);
    }];
}
