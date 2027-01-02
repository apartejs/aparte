/**
 * The machine the agent and the person share: the files as they are now, what changed in them, and
 * the dev servers that run. The tools (tools.ts), the shell (commands.ts) and the views (views.ts)
 * all work on this one, which is why what one does shows in the others.
 */
import type { AparteBrowserPage } from '@aparte/core';
import { initialFiles, type Files } from './repo';
import { pageOf } from './sandbox';

/** The folder the repository is in, as the prompts show it. */
export const HOME = '~/spanwise';

export interface Change { path: string; before: string; after: string }

/** A change the agent asks to make, until somebody answers. */
export interface Proposal extends Change { answer(yes: boolean): void }

export interface Project {
    readonly files: Files;
    write(path: string, content: string): void;
    /** Every file that is not as the branch had it. */
    changes(): Change[];
    readonly proposal: Proposal | null;
    /** The agent asks to change a file; `null` once it has its answer. */
    propose(proposal: Proposal | null): void;
    /** Another task: the files as the branch had them, and no server. */
    reset(): void;
    /** Run a dev server; `stop` ends it. A port that is taken gives the next one. */
    serve(): { port: number; stop(): void };
    /** The ports a server answers on. */
    readonly ports: ReadonlySet<number>;
    /** What an address shows here: the page, while a server runs on that port. */
    page(url: string): AparteBrowserPage;
    /** Told when a file changes or is about to (`files`), and when a server comes or goes. Returns what stops it. */
    watch(changed: (what: 'files' | 'servers') => void): () => void;
}

export function createProject(): Project {
    const original = initialFiles();
    const files: Files = new Map(original);
    const ports = new Set<number>();
    let proposal: Proposal | null = null;
    const watchers = new Set<(what: 'files' | 'servers') => void>();
    const tell = (what: 'files' | 'servers'): void => { for (const watcher of [...watchers]) watcher(what); };
    return {
        files,
        ports,
        write(path, content) {
            files.set(path, content);
            tell('files');
        },
        changes: () => [...files]
            .filter(([path, content]) => original.get(path) !== content)
            .map(([path, content]) => ({ path, before: original.get(path) ?? '', after: content })),
        get proposal() { return proposal; },
        propose(next) {
            proposal = next;
            tell('files');
        },
        reset() {
            proposal = null;
            files.clear();
            for (const [path, content] of original) files.set(path, content);
            tell('files');
        },
        serve() {
            let port = 5173;
            while (ports.has(port)) port++;
            ports.add(port);
            tell('servers');
            return { port, stop: () => { if (ports.delete(port)) tell('servers'); } };
        },
        page(url) {
            const at = new URL(url);
            if (at.hostname !== 'localhost' && at.hostname !== '127.0.0.1') return { src: url };
            if (!ports.has(Number(at.port))) return { refused: `Nothing answers at ${at.host}. Run pnpm dev in a terminal to start the page.` };
            if (at.pathname !== '/') return { refused: `${at.pathname} is not a page of this project.` };
            const { html, title } = pageOf(files);
            return { srcdoc: html, title };
        },
        watch(changed) {
            watchers.add(changed);
            return () => { watchers.delete(changed); };
        },
    };
}
