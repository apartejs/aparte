/**
 * One holder per name across the pages of an origin (Web Locks), or across this page alone where the
 * platform has none: an `http:` page, an old web view, a phone. A page that closes gives back what it held.
 */

/** Take `name`, and get what gives it back, which may answer once it is free. `null` at once when somebody has it; `wait`: once they let go. */
export type TakeLock = (name: string, wait?: boolean) => Promise<(() => void | Promise<unknown>) | null>;

const here = new Map<string, Promise<void>>();

const inThisPage: TakeLock = async (name, wait = false) => {
    while (here.has(name)) {
        if (!wait) return null;
        await here.get(name);
    }
    let done!: () => void;
    here.set(name, new Promise((resolve) => { done = resolve; }));
    return () => { here.delete(name); done(); };
};

interface Locks { request(name: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown): Promise<unknown> }

export const takeLock: TakeLock = (name, wait = false) => {
    const { locks } = (globalThis as { navigator?: { locks?: Locks } }).navigator ?? {};
    if (typeof locks?.request !== 'function') return inThisPage(name, wait);
    return new Promise((resolve, reject) => {
        // What gives it back answers once it is free: the browser says so a moment later.
        const over = locks.request(name, { ifAvailable: !wait }, (lock) => {
            if (!lock) { resolve(null); return undefined; }
            return new Promise<void>((give) => { resolve(() => { give(); return over; }); });
        });
        over.catch((error: unknown) => {
            // An opaque origin (a sandboxed frame) has the API and refuses it.
            void inThisPage(name, wait).then(resolve, () => reject(error));
        });
    });
};
