/**
 * Web Locks as a page sees them, which jsdom has not. They are asked of another process: the answer comes a task later. One given
 * back is free a task later at the earliest, and the promise of `request` settles then. Measured in Chromium, Firefox and WebKit:
 * taken again on the next line, 0 times out of 200; once that promise has settled, 200 times out of 200.
 */
const later = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** `free`: how long one given back takes to be free, in ms. */
export function browserLocks(free = 0) {
    const held = new Map<string, Promise<void>>();
    return {
        async request(name: string, { ifAvailable = false }: { ifAvailable?: boolean }, run: (lock: { name: string } | null) => unknown): Promise<unknown> {
            await later(0);
            for (let at = held.get(name); at; at = held.get(name)) { if (ifAvailable) return run(null); await at; }
            let done!: () => void;
            held.set(name, new Promise((r) => { done = r; }));
            try { return await run({ name }); } finally { await later(free); held.delete(name); done(); }
        },
    };
}
