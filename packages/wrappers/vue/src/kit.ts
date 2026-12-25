/**
 * `@aparte/vue/kit`: a kit made of Vue components.
 *
 *     aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'mine', roles: { button: MyButton } }));
 *
 * Core mounts a role in a box anywhere under the chat; Vue draws it there, as a child of the
 * nearest `<AparteChat>` or `<AparteUi>` as far as `inject()` is concerned. Its own entry: an app
 * without such a kit does not load it.
 */
import {
    createApp, defineComponent, h, inject, nextTick, onErrorCaptured, onMounted, provide, render, shallowRef, useTemplateRef, watch,
    type AppContext, type Component, type ComponentInternalInstance, type InjectionKey, type PropType, type ShallowRef,
} from 'vue';
import type { AparteKit, Role, RoleMount, RoleProps, RoleSlot } from '@aparte/core/kit';
import { defineKit as defineMountedKit } from '@aparte/core/kit';
import { OUTLET } from './internal/outlet.js';

/**
 * What a component of the kit receives, by role: `defineProps<KitProps['button']>()`. A dialog's
 * `content` is a component to place. An interface to index, not a generic: Vue's compiler reads the
 * type of `defineProps` itself, and cannot follow a parameter.
 */
export interface KitProps extends RoleProps<Component> {}

interface VueKit {
    /** The contract this file was written for: write the number, do not import it. */
    contract: number;
    /** For the warnings of development. */
    name: string;
    /** One component a role. A role left out is the browser's element. */
    roles: { [R in Role]?: Component };
    /** The classes of the few buttons, menus and dialogs core keeps drawing itself. */
    classes?: AparteKit['classes'];
}

type Props = RoleProps<HTMLElement>[Role];
/** Where a role is drawn, as `inject()` and the app's plugins see it. */
type Around = Pick<ComponentInternalInstance, 'appContext'> & { provides: AppContext['provides'] };

const SLOT: InjectionKey<RoleSlot> = Symbol('aparte-role-slot');
/** What core gives the role being drawn: `layer` to float in, `dir`, `icon(name)`. In any component of the kit. */
export function useRoleSlot(): RoleSlot {
    const slot = inject(SLOT, null);
    if (!slot) throw new Error('[aparte] useRoleSlot() is for a component of a kit, drawn by the chat');
    return slot;
}

const CELL: InjectionKey<ShallowRef<Props>> = Symbol('aparte-role-props');
const placed = new WeakMap<HTMLElement, Component>();
/** A dialog's content, an element of core, as a component to place. Core takes it back each time the dialog closes. */
function contentOf(node: HTMLElement): Component {
    let component = placed.get(node);
    if (!component) {
        component = defineComponent({
            setup() {
                const own = useTemplateRef<HTMLElement>('own');
                const cell = inject(CELL)!;
                const place = (): void => {
                    if (own.value && node.parentNode !== own.value && (cell.value as RoleProps<HTMLElement>['dialog']).open) own.value.append(node);
                };
                onMounted(place);
                watch(cell, place, { flush: 'post' });
                return () => h('div', { ref: 'own', style: 'display: contents' });
            },
        });
        placed.set(node, component);
    }
    return component;
}

/** In production Vue gives the place of an error as the address of its page: these two are event handlers. */
const FROM_A_HANDLER = /event handler|#runtime-(5|6)$/;

const MountedRole = defineComponent({
    props: {
        component: { type: Object as PropType<Component>, required: true },
        cell: { type: Object as PropType<ShallowRef<Props>>, required: true },
        slot: { type: Object as PropType<RoleSlot>, required: true },
    },
    setup({ component, cell, slot }) {
        const failed = shallowRef(false);
        // What core says again (an icon set, a reading direction) comes with the props: read with them,
        // or a component with no prop of its own, a provider around the others, keeps the old one.
        const again = <T>(read: () => T): T => { void cell.value; return read(); };
        provide(SLOT, Object.create(slot, {
            icon: { value: (name: string) => again(() => slot.icon(name)) },
            dir: { get: () => again(() => slot.dir) },
        }) as RoleSlot);
        provide(CELL, cell);
        onErrorCaptured((error, _from, info) => {
            // One thrown by a click is the app's, and the component is still good.
            if (FROM_A_HANDLER.test(info)) {
                if (typeof reportError === 'function') reportError(error); else console.error(error);
                return false;
            }
            failed.value = true;
            void nextTick(() => slot.failed(error)); // never in the middle of a render: core takes it down at once
            return false;
        });
        const ready = (): void => { if (!failed.value) slot.ready(); };
        onMounted(ready);
        watch(cell, ready, { flush: 'post' });
        return () => {
            if (failed.value) return null;
            const props = cell.value as Props & { content?: HTMLElement | null };
            return h(component, props.content ? { ...props, content: contentOf(props.content) } : props);
        };
    },
});

let alone: Around | null = null;
/** The nearest wrapper; for a tag written by hand, an app of our own, without the contexts of the page's. */
function around(slot: RoleSlot): Around {
    if (slot.outlet) return slot.outlet as Around;
    if (!alone) {
        const { _context } = createApp({}) as unknown as { _context: AppContext };
        alone = { appContext: _context, provides: _context.provides };
    }
    return alone;
}

/**
 * A choice is about to act, right after this call, and Vue draws only later: the focus trap of a
 * menu still on the screen would take back the hidden field a copy is made from. It hears of no
 * focus until the next render.
 */
function hush(): void {
    const stop = (event: Event): void => event.stopImmediatePropagation();
    for (const type of ['focusin', 'focusout']) addEventListener(type, stop, true);
    queueMicrotask(() => { for (const type of ['focusin', 'focusout']) removeEventListener(type, stop, true); });
}

const page = Math.random().toString(36).slice(2, 6);
let boxes = 0;

/** The kit `config.setKit()` takes, made of Vue components. */
export function defineKit(kit: VueKit): AparteKit {
    const drawnBy = (component: Component): RoleMount<Role> => (box, props, slot) => {
        const cell = shallowRef(props);
        let here = true;
        // A microtask later: a wrapper has its element once its own tree is in place.
        queueMicrotask(() => {
            if (!here) return;
            const { appContext, provides } = around(slot);
            const vnode = h(MountedRole, { component, cell, slot });
            // `useId()` counts from zero in each root: a prefix a box, or two fields share an id.
            const config = Object.assign(Object.create(appContext.config) as AppContext['config'], {
                idPrefix: `${appContext.config.idPrefix ?? 'v'}-${page}${boxes++}`,
            });
            vnode.appContext = { ...appContext, provides, config };
            render(vnode, box);
        });
        return {
            update(next) {
                cell.value = next;
                if (slot.picked) hush();
            },
            destroy() {
                here = false;
                render(null, box);
            },
        };
    };
    const roles = Object.fromEntries(Object.entries(kit.roles).map(([role, component]) => [role, drawnBy(component)])) as AparteKit['roles'];
    return defineMountedKit({
        contract: kit.contract, name: kit.name, roles, outlet: OUTLET, ...(kit.classes ? { classes: kit.classes } : {}),
    });
}
