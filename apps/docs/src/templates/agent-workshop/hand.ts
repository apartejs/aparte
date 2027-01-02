/**
 * The agent's own browser: it opens the project's page, types and clicks in it as a person would, and
 * reads what it shows. Somebody who opens it beside the chat sees its mouse move; with nobody watching,
 * it works in a page that is not on the screen.
 *
 * The page is in a frame this page cannot reach into, so the two speak by messages: `HAND` is put in
 * the page, and does there what it is asked. In your app, it is the browser your server drives
 * (Playwright, a computer-use tool) that types and clicks, and tells `point` where.
 */
import type { AparteBrowser, AparteBrowserPage } from '@aparte/core';
import { reducedMotion } from '../runtime';
import type { Project } from './project';

/** What it does on the page, a control by its name: fill it with some text, or press it. */
export type Step = { fill: string; with: string } | { click: string };

export interface Hand {
    /** Open the page afresh, take the steps in turn, and say what it shows then. */
    use(steps: readonly Step[], signal: AbortSignal): Promise<string>;
    /** Somebody opens the agent's browser: it shows the page where the agent has left it. Returns what ends it. */
    show(browser: AparteBrowser): () => void;
    /** Another task: no page, and the server it started is stopped. */
    reset(): void;
}

/** In the page: finds a control by its name, and acts on it. A person's own click gives it the focus, never the agent's. */
const HAND = `<script>
HTMLElement.prototype.focus = () => {};
const named = (name) => [...document.querySelectorAll('input, button, a')].find((el) => (el.getAttribute('aria-label') || el.textContent).trim() === name);
const said = (el) => [...el.childNodes].map((node) => node.value ?? node.textContent.trim()).filter(Boolean).join(' | ');
addEventListener('message', ({ data, source }) => {
    if (source !== parent) return;
    const el = data.name && named(data.name);
    let answer = null;
    if (data.act === 'read') answer = [...document.querySelectorAll('header, li')].map(said).join('\\n');
    else if (!el) answer = null;
    else if (data.act === 'find') {
        el.scrollIntoView({ block: 'nearest' });
        const box = el.getBoundingClientRect();
        answer = { x: box.left + Math.min(box.width / 2, 48), y: box.top + box.height / 2 };
    } else {
        if (data.act === 'click') el.click();
        else { el.value = data.text; el.dispatchEvent(new Event('input', { bubbles: true })); }
        answer = true;
    }
    parent.postMessage({ hand: data.id, answer }, '*');
});
parent.postMessage({ hand: 'ready' }, '*');
${'</'}script>`;

/** A page that does not answer within this has gone. */
const PATIENCE = 3000;

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const stopIf = (signal?: AbortSignal): void => { if (signal?.aborted) throw new Error('Stopped.'); };
const nameOf = (step: Step): string => ('fill' in step ? step.fill : step.click);

export function createHand(project: Project): Hand {
    /** What has been done on the page since it was opened: a browser opened later does it again, at once. */
    let taken: Step[] = [];
    let server: { port: number; stop(): void } | null = null;
    /** The browser somebody has open, and the one that is used when nobody has. */
    let watched: Player | null = null;
    let hidden: Player | null = null;

    const page = (url: string): AparteBrowserPage => {
        const answer = project.page(url);
        return 'srcdoc' in answer ? { ...answer, srcdoc: answer.srcdoc + HAND } : answer;
    };
    const address = (): string | null => {
        const [port] = project.ports;
        return port === undefined ? null : `http://localhost:${port}/`;
    };

    /** One browser, and how far it is in what was done. */
    class Player {
        private done = 0;
        private made = 0;
        private opened: Promise<unknown> = Promise.resolve();
        private turn: Promise<void> = Promise.resolve();

        constructor(readonly browser: AparteBrowser) { browser.resolve = page; }

        /** The page afresh: a file changed, or another try begins. */
        open(): Promise<unknown> {
            this.done = 0;
            this.turn = Promise.resolve();
            const url = address();
            this.opened = this.heard('ready');
            if (!url) return this.opened;
            if (this.browser.url === url) this.browser.reload(); else this.browser.url = url;
            return this.opened;
        }

        /** Do what it has not done yet: the last step at a hand's pace, for whoever watches, and the ones before at once. */
        catchUp(live: boolean, signal?: AbortSignal): Promise<void> {
            this.turn = this.turn.then(async () => {
                await this.opened;
                while (this.done < taken.length) {
                    const step = taken[this.done++]!;
                    await this.take(step, live && this.done === taken.length && !reducedMotion(), signal);
                }
            });
            return this.turn;
        }

        read(): Promise<unknown> { return this.ask({ act: 'read' }); }
        stop(): void { this.browser.remove(); }

        /** Stop is heard between two letters, and before a click: the step is left where it is. */
        private async take(step: Step, slowly: boolean, signal?: AbortSignal): Promise<void> {
            const name = nameOf(step);
            const at = await this.ask({ act: 'find', name }) as { x: number; y: number } | null;
            stopIf(signal);
            if (!at) throw new Error(`Nothing on the page is called “${name}”.`);
            const click = 'click' in step;
            if (slowly) {
                await this.browser.point({ ...at, label: click ? `Click ${name}` : `Type ${step.with}`, press: true });
                await pause(300);
                stopIf(signal);
            }
            if (click) await this.ask({ act: 'click', name });
            else for (let end = slowly ? 1 : step.with.length; end <= step.with.length; end++) {
                await this.ask({ act: 'fill', name, text: step.with.slice(0, end) });
                if (slowly) await pause(45);
                stopIf(signal);
            }
            if (!slowly) return;
            // Done: what it said it would do is over.
            await this.browser.point(at);
            await pause(300);
        }

        private ask(what: { act: string; name?: string; text?: string }): Promise<unknown> {
            const id = ++this.made;
            const answer = this.heard(id);
            this.browser.contentWindow?.postMessage({ ...what, id }, '*');
            return answer;
        }

        private heard(id: number | 'ready'): Promise<unknown> {
            return new Promise((done, failed) => {
                const end = (): void => { clearTimeout(timer); removeEventListener('message', hear); };
                const hear = ({ data, source }: MessageEvent<{ hand?: unknown; answer?: unknown }>): void => {
                    if (data?.hand !== id || source !== this.browser.contentWindow) return;
                    end();
                    done(data.answer);
                };
                const timer = setTimeout(() => { end(); failed(new Error('The page was closed.')); }, PATIENCE);
                addEventListener('message', hear);
            });
        }
    }

    /** The page on no screen. */
    function offScreen(): Player {
        if (hidden) return hidden;
        const box = document.createElement('div');
        box.hidden = true;
        document.body.append(box);
        const browser = document.createElement('aparte-browser');
        box.append(browser);
        hidden = new Player(browser);
        hidden.open().catch(() => {});
        return hidden;
    }

    // The dev server loads the page again when a file changes: what was typed in it is gone.
    project.watch((what) => {
        if (what !== 'files') return;
        taken = [];
        for (const player of [watched, hidden]) player?.open().catch(() => {});
    });

    return {
        async use(steps, signal) {
            if (project.ports.size === 0) server = project.serve();
            taken = [];
            for (const player of [watched, hidden]) player?.open().catch(() => {});
            try {
                for (const step of steps) {
                    stopIf(signal);
                    taken.push(step);
                    const player = watched ?? offScreen();
                    try {
                        await player.catchUp(true, signal);
                    } catch (error) {
                        // Left in the middle: a browser opened later does not do it to the end.
                        if (signal.aborted) taken.pop();
                        if (player === watched || player === hidden) throw error;
                        // Closed under its hand: it goes on where nobody looks.
                        await offScreen().catchUp(false, signal);
                    }
                }
                const player = watched ?? offScreen();
                const shown = await player.read();
                return `${address() ?? ''}\n${String(shown)}`;
            } finally {
                // Stopped or failed in the middle too: its hand leaves the page with it.
                for (const player of [watched, hidden]) void player?.browser.point(null);
            }
        },
        show(browser) {
            const player = new Player(browser);
            watched = player;
            if (address()) void player.open().then(() => player.catchUp(false)).catch(() => {});
            return () => { if (watched === player) watched = null; };
        },
        reset() {
            taken = [];
            server?.stop();
            server = null;
            hidden?.stop();
            hidden = null;
        },
    };
}
