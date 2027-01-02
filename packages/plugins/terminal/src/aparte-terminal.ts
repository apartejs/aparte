/**
 * `<aparte-terminal>` — every command of the conversation a chat shows, one after the other.
 *
 * It keeps no copy: it reads the chat's messages, once a frame at most, when a call moved (the run's
 * events) or when the chat drew something else (another conversation, another version of a reply).
 * So it holds the commands of the conversation on screen, live or reloaded, and no others.
 *
 * Light DOM, like core. A command is drawn as it is under its line in the reply.
 */
import { resolveConfig, subscribeConfigChange, type AparteConfig, type AparteMessage, type AparteSegment, type AparteToolCallSegment } from '@aparte/core';
import { RunDrawing, statusOf } from './drawing.js';
import { Follow } from './follow.js';
import { runOf, watchers } from './setup.js';
import { ensureStyles } from './styles.js';
import { word } from './words.js';

/** Where the commands are read: a chat element, its transcript, or anything with `getMessages()`. */
export type AparteTerminalSource = (Element | object) & { getMessages?: () => readonly AparteMessage[] };

/** What `@aparte/plugin-subagents` keeps on the segment that stands for a sub-agent, as far as this reads it. */
interface Lane { name?: unknown; status?: unknown; segments?: unknown }
/** How deep a sub-agent of a sub-agent is followed. */
const DEEPEST = 16;

interface Found { key: string; segment: AparteToolCallSegment; agent: string }

const isOpen = (status: unknown): boolean => status === undefined || status === 'pending' || status === 'awaiting-approval';

/** Every call of `segments`, those of its sub-agents where they were opened. `over`: nothing in it goes on any more. */
function* callsIn(segments: readonly AparteSegment[], key: string, agent = '', over = false, depth = 0): Generator<Found> {
    for (const segment of segments) {
        const at = `${key}/${segment.id}`;
        if (segment.type === 'tool_call') {
            const call = segment as AparteToolCallSegment;
            // Read back from a page that closed: what was running there runs no more.
            yield { key: at, agent, segment: over && isOpen(call.status) ? { ...call, status: 'aborted' } : call };
        }
        const lane = (segment as { subagent?: Lane }).subagent;
        if (depth >= DEEPEST || !lane || typeof lane !== 'object' || !Array.isArray(lane.segments)) continue;
        const goesOn = !over && (lane.status === 'running' || lane.status === 'waiting')
            && (segment.type === 'tool_call' ? isOpen((segment as AparteToolCallSegment).status) : segment.isStreaming === true);
        yield* callsIn(lane.segments as AparteSegment[], at, typeof lane.name === 'string' ? lane.name : agent, !goesOn, depth + 1);
    }
}

/** Importable where there is no DOM: the class then extends nothing and is never defined. */
const ElementBase = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * Every command of the conversation on screen, in order, each with what it wrote and how it ended:
 * a pane beside the chat, to watch. It follows a command as it writes, shows the saved ones after a
 * reload, and changes with the conversation. Its commands are those of the tools `setupTerminal`
 * names, its sub-agents' included, each under its name. Nothing to type: the app runs the commands.
 *
 * @element aparte-terminal
 *
 * @attr {string} for - The `id` of the chat: `<aparte-chat>`, its transcript, or any element with `getMessages()`. Or set the `chat` property.
 * @attr {boolean} data-empty - Written BY the element while the conversation has no command. Read-only.
 *
 * @cssprop [--aparte-terminal-bg=var(--aparte-surface-1)] - The ground of a command.
 * @cssprop [--aparte-terminal-ink=var(--aparte-text)] - What it writes, where it asks for no colour.
 * @cssprop [--aparte-terminal-black=var(--aparte-text-muted)] - What a command writes in black or in grey.
 * @cssprop [--aparte-terminal-red=var(--aparte-error-ink)] - Red.
 * @cssprop [--aparte-terminal-green=var(--aparte-success-ink)] - Green.
 * @cssprop [--aparte-terminal-yellow=var(--aparte-warning-ink)] - Yellow.
 * @cssprop [--aparte-terminal-blue=var(--aparte-info-ink)] - Blue.
 * @cssprop [--aparte-terminal-magenta] - Magenta. As strong as the chat's own colours, light and dark.
 * @cssprop [--aparte-terminal-cyan] - Cyan. As strong as the chat's own colours, light and dark.
 * @cssprop [--aparte-terminal-white=var(--aparte-text)] - What a command writes in white.
 *
 * @example The chat in one pane, its commands in the other
 * ```html
 * <aparte-split>
 *   <aparte-chat id="chat">…</aparte-chat>
 *   <aparte-terminal for="chat"></aparte-terminal>
 * </aparte-split>
 * <script type="module">
 *   import { setupTerminal } from '@aparte/plugin-terminal';
 *
 *   setupTerminal({ tool: 'run_command' });
 * </script>
 * ```
 */
export class AparteTerminal extends ElementBase {
    static get observedAttributes(): string[] { return ['for']; }

    private _chat: AparteTerminalSource | null = null;
    private readonly _runs = new Map<string, { segment: AparteToolCallSegment; drawing: RunDrawing | null }>();
    private _empty: HTMLElement | null = null;
    private _follow: Follow | null = null;
    /** What it listens to, while it is in the page. */
    private _stops: (() => void)[] = [];
    /** The chat it listens to: another may take its name since. */
    private _heard: AparteTerminalSource | null = null;
    private _label = '';
    private _queued = false;

    /** The chat, when it has no `id` for the `for` attribute: an element, or anything with `getMessages()`. */
    get chat(): AparteTerminalSource | null { return this._chat; }
    set chat(value: AparteTerminalSource | null) {
        this._chat = value;
        this._listen();
    }

    /** Read the conversation again. The element does it on its own when a call moves, and when the chat shows another conversation. */
    refresh(): void { this._draw(true); }

    /** Bring one command into view, by the id of its tool call. `false`: it is not in this conversation, or has not run. */
    reveal(toolCallId: string): boolean {
        const run = [...this._runs.values()].find(({ segment, drawing }) => drawing && segment.toolCall?.id === toolCallId);
        if (!run) return false;
        // The pane scrolls, and not the page around it.
        this.scrollTop += run.drawing!.root.getBoundingClientRect().top - this.getBoundingClientRect().top - this.clientTop;
        return true;
    }

    connectedCallback(): void {
        ensureStyles();
        this._follow ??= new Follow(this);
        if (!this.hasAttribute('role')) this.setAttribute('role', 'region');
        // It scrolls: the keyboard reaches what is further up.
        if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
        this._listen();
    }

    disconnectedCallback(): void { this._deafen(); }

    attributeChangedCallback(_name: string, before: string | null, value: string | null): void {
        if (before !== value) this._listen();
    }

    private _source(): AparteTerminalSource | null {
        if (this._chat) return this._chat;
        const id = this.getAttribute('for');
        if (!id) return null;
        // Beside it first: a shadow root keeps its names to itself.
        const root = this.getRootNode() as Partial<ShadowRoot>;
        return root.getElementById?.(id) ?? this.ownerDocument.getElementById(id);
    }

    private _deafen(): void { for (const stop of this._stops.splice(0)) stop(); }

    private _listen(): void {
        if (!this.isConnected) return;
        this._deafen();
        const soon = (): void => {
            if (this._queued) return;
            this._queued = true;
            requestAnimationFrame(() => { this._queued = false; if (this.isConnected) this._draw(); });
        };
        watchers.add(soon);
        this._stops.push(() => watchers.delete(soon), subscribeConfigChange(this, () => this.refresh()));
        const source = this._source() as (AparteTerminalSource & { getElement?: () => Element | null }) | null;
        this._heard = source;
        if (!this._chat && this.hasAttribute('for')) {
            // Named, the chat may come later, or be another element under the same name.
            const named = new MutationObserver(() => { if (this._source() !== this._heard) this._listen(); });
            named.observe(this.getRootNode(), { childList: true, subtree: true, attributes: true, attributeFilter: ['id'] });
            this._stops.push(() => named.disconnect());
        }
        const chat = source instanceof Element ? source : source?.getElement?.() ?? null;
        if (chat) {
            // Another conversation, another version of a reply: messages come and go in it.
            const drawn = new MutationObserver(soon);
            drawn.observe(chat, { childList: true, subtree: true });
            this._stops.push(() => drawn.disconnect());
            // A chat with a config of its own changes its words by itself.
            if (resolveConfig(chat) !== resolveConfig(this)) this._stops.push(subscribeConfigChange(chat, () => this.refresh()));
        }
        this.refresh();
    }

    private _messages(): readonly AparteMessage[] {
        const source = this._source();
        const reader = source?.getMessages ? source : source instanceof Element ? source.querySelector('aparte-chat-viewport') as AparteTerminalSource | null : null;
        return reader?.getMessages?.() ?? [];
    }

    /** `whole`: every command, and not only those that moved (its words, its kit). */
    private _draw(whole = false): void {
        const source = this._source();
        const config = resolveConfig(source instanceof Element ? source : this);
        const seen = new Set<string>();
        let last: Element | null = null;
        for (const message of this._messages()) for (const { key, segment, agent } of callsIn(message.segments ?? [], message.id)) {
            seen.add(key);
            const before = this._runs.get(key);
            // A message read never changes: the same call is drawn already.
            let drawing = before?.drawing ?? null;
            if (whole || before?.segment !== segment) {
                drawing = this._drawRun(segment, agent, config, drawing);
                this._runs.set(key, { segment, drawing });
            }
            if (!drawing) continue;
            const place: Element | null = last ? last.nextElementSibling : this.firstElementChild;
            if (place !== drawing.root) this.insertBefore(drawing.root, place);
            last = drawing.root;
        }
        for (const [key, { drawing }] of this._runs) if (!seen.has(key)) { drawing?.root.remove(); this._runs.delete(key); }
        this._drawEmpty(last === null, config);
        this._name(word(config, 'terminalCommands'));
        this._follow?.keep();
    }

    /** `null`: another tool's call, or a command that has not run. */
    private _drawRun(segment: AparteToolCallSegment, agent: string, config: AparteConfig, drawing: RunDrawing | null): RunDrawing | null {
        const run = runOf(segment, config);
        const status = run && statusOf(segment, run);
        if (!run || !status || status === 'waiting' || status === 'refused') {
            drawing?.root.remove();
            return null;
        }
        const at = drawing ?? new RunDrawing(false);
        at.show(run, status, config, agent);
        return at;
    }

    private _drawEmpty(empty: boolean, config: AparteConfig): void {
        this.toggleAttribute('data-empty', empty);
        if (!empty) { this._empty?.remove(); this._empty = null; return; }
        if (!this._empty) {
            this._empty = document.createElement('div');
            this._empty.className = 'aparte-empty';
            const icon = document.createElement('aparte-icon');
            icon.setAttribute('name', 'terminal');
            const text = document.createElement('p');
            text.className = 'aparte-empty__text';
            this._empty.append(icon, text);
            this.append(this._empty);
        }
        // Written when it changes: a chat that holds the pane hears each change in it, and would have it drawn for ever.
        const text = this._empty.lastElementChild!, said = word(config, 'terminalEmpty');
        if (text.textContent !== said) text.textContent = said;
    }

    /** The name the page gave it stays. */
    private _name(label: string): void {
        if (this.hasAttribute('aria-labelledby') || (this.getAttribute('aria-label') ?? this._label) !== this._label) return;
        this._label = label;
        this.setAttribute('aria-label', label);
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-terminal')) customElements.define('aparte-terminal', AparteTerminal);

declare global {
    interface HTMLElementTagNameMap {
        'aparte-terminal': AparteTerminal;
    }
}
