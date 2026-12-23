/**
 * `@aparte/angular/kit`: a kit made of Angular components.
 *
 *     aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'mine', roles: { button: { component: MyButton } } }));
 *
 * Before or after the app starts. Core mounts a role in a box anywhere under the chat; Angular
 * draws it there with the injector of the nearest `<aparte-chat>`, `<aparte-ui>` or directive, so
 * it sees what the app provides above. Its own entry: an app without such a kit does not load it.
 */
import {
    ApplicationRef, EnvironmentInjector, ErrorHandler, EventEmitter, InjectionToken, Injector, NgZone, afterNextRender,
    createComponent, untracked, type ComponentRef, type InputSignal, type StaticProvider, type Type,
} from '@angular/core';
import { createApplication, ɵSharedStylesHost } from '@angular/platform-browser';
import type { AparteKit, Role, RoleClasses, RoleMount, RoleProps, RoleSlot } from '@aparte/core/kit';
import { defineKit as defineMountedKit } from '@aparte/core/kit';

/** What a component of the kit is: one input, the props of its role. The rest comes from {@link ROLE_SLOT}. */
export interface RoleView<R extends Role> {
    props: InputSignal<RoleProps<HTMLElement>[R]>;
}

/** What core gives the role being drawn: `layer`, `dir`, `icon()`. Read them as you draw, not as you are built. */
export const ROLE_SLOT = new InjectionToken<RoleSlot>('aparte.role.slot');

interface RoleDef<R extends Role> {
    component: Type<RoleView<R>>;
    /** The services of the role (a dialog's, a menu's), made again for each place it is drawn in. */
    providers?: StaticProvider[];
}

interface AngularKit {
    /** The contract this file was written for: write the number, do not import it. */
    contract: number;
    /** For the warnings of development. */
    name: string;
    /** One component a role, or its classes. A role left out is the browser's element. */
    roles: { [R in Role]?: RoleDef<R> | RoleClasses[R] };
    /** Made again for every role: where surfaces open, the reading direction. */
    providers?: StaticProvider[];
    /** The classes of the few buttons, menus and dialogs core keeps drawing itself. */
    classes?: AparteKit['classes'];
}

/** The key `<aparte-chat>`, `<aparte-ui>` and the directives leave their injector under. */
const OUTLET = Symbol.for('aparte.angular');

/**
 * An application that needs no zone.js. `provideZonelessChangeDetection` says it since Angular 20
 * and the wrapper supports 19: written out, it is the same on every version.
 */
class NoZone implements NgZone {
    readonly hasPendingMicrotasks = false;
    readonly hasPendingMacrotasks = false;
    readonly isStable = true;
    readonly onUnstable = new EventEmitter<unknown>();
    readonly onMicrotaskEmpty = new EventEmitter<unknown>();
    readonly onStable = new EventEmitter<unknown>();
    readonly onError = new EventEmitter<unknown>();
    run<T>(fn: (...args: unknown[]) => T, applyThis?: unknown, applyArgs?: unknown[]): T { return fn.apply(applyThis, applyArgs ?? []); }
    runGuarded<T>(fn: (...args: unknown[]) => T, applyThis?: unknown, applyArgs?: unknown[]): T { return fn.apply(applyThis, applyArgs ?? []); }
    runOutsideAngular<T>(fn: (...args: unknown[]) => T): T { return fn(); }
    runTask<T>(fn: (...args: unknown[]) => T, applyThis?: unknown, applyArgs?: unknown[]): T { return fn.apply(applyThis, applyArgs ?? []); }
}

/** For a chat no Angular wrapper holds (a tag written by hand): an application of ours, made once, when a role first needs it. */
let own: Promise<ApplicationRef> | null = null;
async function ownInjector(): Promise<Injector> {
    const start = (): Promise<ApplicationRef> => createApplication({ providers: [{ provide: NgZone, useClass: NoZone }] });
    let app = await (own ??= start());
    if (app.destroyed) app = await (own = start()); // the page destroyed Angular's platform since
    return app.injector;
}

type Failing = Map<ComponentRef<unknown>, (error: unknown) => void>;
interface Place {
    env: EnvironmentInjector;
    app: ApplicationRef;
    views: Failing;
    watch(): void;
    enter(run: () => void): void;
}
const places = new WeakMap<ApplicationRef, Omit<Place, 'env'>>();
function placeOf(parent: Injector): Place {
    const env = parent.get(EnvironmentInjector);
    const app = env.get(ApplicationRef);
    let place = places.get(app);
    if (!place) {
        const zone = env.get(NgZone);
        const views: Failing = new Map();
        place = { app, views, watch: findWhatThrows(env.get(ErrorHandler), views), enter: (run) => zone.run(() => untracked(run)) };
        places.set(app, place);
    }
    return { ...place, env };
}

/**
 * A view that throws in a tick stops the loop, and the views after it are not drawn. Angular says
 * it to `ErrorHandler` without naming the view: each of ours is asked again, and the one that
 * throws is taken out. The handler is the app's own again once none of ours is left.
 */
function findWhatThrows(handler: ErrorHandler, views: Failing): () => void {
    let original: ErrorHandler['handleError'] | null = null;
    let busy = false;
    const asked = (error: unknown): void => {
        original!.call(handler, error);
        if (busy) return;
        busy = true;
        try {
            for (const [ref, fail] of [...views]) {
                try { ref.changeDetectorRef.detectChanges(); } catch (its) { fail(its); }
            }
        } finally { busy = false; }
    };
    return () => {
        if (views.size > 0 && !original) {
            original = handler.handleError;
            handler.handleError = asked;
        } else if (views.size === 0 && original && handler.handleError === asked) {
            handler.handleError = original;
            original = null;
        }
    };
}

function drawnBy(def: RoleDef<Role>, shared: StaticProvider[]): RoleMount<Role> {
    return (box, first, slot) => {
        let props: unknown = first;
        let here = true;
        let place: Place;
        let injector: { destroy(): void };
        let ref: ComponentRef<unknown> | null = null;
        const fail = (error: unknown): void => {
            if (ref) place.views.delete(ref);
            slot.failed(error);
        };
        const draw = (): void => {
            try {
                ref!.setInput('props', props);
                ref!.changeDetectorRef.detectChanges();
                afterNextRender({ read: () => slot.ready() }, { injector: place.env });
            } catch (error) { fail(error); }
        };
        const start = (parent: Injector): void => {
            if (!here) return;
            place = placeOf(parent);
            const elementInjector = Injector.create({
                parent, providers: [{ provide: ROLE_SLOT, useValue: slot }, ...shared, ...(def.providers ?? [])],
            });
            injector = elementInjector as unknown as { destroy(): void };
            // Angular writes the styles of its components in the page's head. A key of its own, not
            // a public one: `the-kit-draws-in-a-shadow-root` says when it moves.
            const root = box.getRootNode();
            if (root instanceof ShadowRoot) place.env.get(ɵSharedStylesHost).addHost(root);
            place.enter(() => {
                try {
                    ref = createComponent(def.component as Type<unknown>, { environmentInjector: place.env, elementInjector });
                    const host = ref.location.nativeElement as HTMLElement;
                    host.style.display = 'contents';
                    box.append(host);
                    place.views.set(ref, fail);
                    place.watch();
                    place.app.attachView(ref.hostView);
                } catch (error) { fail(error); return; }
                draw();
            });
        };
        // One turn later: an element enters the page before its directive is made.
        void Promise.resolve().then(() => (slot.outlet as Injector | null) ?? ownInjector()).then(start).catch(fail);
        return {
            update(next) {
                props = next;
                if (ref) place.enter(draw);
            },
            destroy() {
                here = false;
                if (!ref) return;
                place.enter(() => {
                    const gone = ref!;
                    ref = null;
                    place.views.delete(gone);
                    gone.destroy();
                    injector.destroy();
                    place.watch();
                });
            },
        };
    };
}

/** The kit `config.setKit()` takes, made of Angular components. */
export function defineKit({ roles, providers = [], classes, ...kit }: AngularKit): AparteKit {
    const table = Object.fromEntries(Object.entries(roles).map(([role, how]) =>
        [role, 'component' in how ? drawnBy(how as unknown as RoleDef<Role>, providers) : how])) as AparteKit['roles'];
    return defineMountedKit({ ...kit, outlet: OUTLET, roles: table, ...(classes ? { classes } : {}) });
}
