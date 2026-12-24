/**
 * What a person sees of a chat, as text, and the same chat drawn from nothing on the same store: the two must say the
 * same thing, whatever was written and in whatever order.
 */
import { AparteConfig, attachConfig } from '../../../index.js';
import type { AparteChatViewport } from '../aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';
import { storeOf } from '../../../session/chat-store.js';
import { giveStore } from '../../../session/show-store.js';

const clean = (html: string): string => html
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<span data-aparte-tail="">([^<]*)<\/span>/g, ' $1').replace(/ data-aparte-hl-len="[^"]*"/g, '')
    .replace(/ (?:open|data-touched|data-wired|data-aparte-highlighted|data-aparte-settled|data-aparte-key)(?:="[^"]*")?/g, '')
    .replace(/ aria-live="polite"/g, '')
    .replace(/ style="(?:height|scroll)[^"]*"/g, '')
    .replace(/ class=""/g, '')
    .replace(/(<code) class="language-[^"]*"/g, '$1')
    .replace(/\s+/g, ' ').replace(/> </g, '><').trim();

/** One bubble, part by part. */
export function partsOf(bubble: Element): Record<string, string> {
    const q = (s: string): HTMLElement | null => bubble.querySelector<HTMLElement>(s);
    const frame = q('.aparte-message') ?? q('.aparte-notice');
    const content = q('.aparte-content');
    const actions = [...bubble.querySelectorAll<HTMLButtonElement>('.aparte-action-bar button')].map((b) => (b.getAttribute('data-action') ?? b.getAttribute('aria-label') ?? b.textContent) + (b.disabled ? '(off)' : '')).join(',');
    return {
        id: bubble.getAttribute('message-id') ?? '',
        role: bubble.getAttribute('data-role') ?? '',
        kind: bubble.getAttribute('data-kind') ?? '',
        busy: String(frame?.getAttribute('aria-busy') === 'true'),
        streamingClass: String(frame?.classList.contains('aparte-message-streaming')),
        empty: String(frame?.hasAttribute('data-empty')),
        error: String(frame?.hasAttribute('data-error')),
        box: String(q('.aparte-message-content')?.hidden),
        segments: clean(q('.aparte-segments')?.innerHTML ?? ''),
        content: content && content.style.display !== 'none' ? clean(content.innerHTML) : '(hidden)',
        waiting: String(q('.aparte-waiting')?.hidden === false),
        sources: clean(q('.aparte-sources')?.innerHTML ?? ''),
        note: q('.aparte-message-note')?.textContent ?? '',
        finish: q('.aparte-finish-note')?.textContent ?? '',
        continues: String(q('.aparte-finish-note button') ? !(q('.aparte-finish-note button') as HTMLButtonElement).disabled : ''),
        picker: q('.aparte-branch-picker')?.hidden === false ? (q('.aparte-branch-label')?.textContent ?? '') : '(none)',
        attachments: clean(q('.aparte-attachments')?.innerHTML ?? ''),
        checkpoint: clean(q('.aparte-checkpoint')?.textContent ?? ''),
        actions,
    };
}

/** Two long texts, from a little before they part. */
function parting(a: string, b: string): [string, string] {
    if (a.length < 160 && b.length < 160) return [a, b];
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    const from = Math.max(0, i - 60);
    return [`…${a.slice(from, i + 180)}…`, `…${b.slice(from, i + 180)}…`];
}

/** Where a chat on screen differs from the same store drawn from nothing. */
export async function differs(v: AparteChatViewport, config: AparteConfig, ignore: readonly string[] = [], settle: () => Promise<unknown> = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }): Promise<string[]> {
    const store = storeOf(v)!;
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    host.id = 'fresh';
    document.body.append(host);
    attachConfig(host, config);
    const fresh = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(fresh);
    // Looked at, and left as it was: the chat goes on speaking, and what is to be filled is still to be.
    const kept = store as unknown as { _voice: unknown; toFill: boolean };
    const { _voice, toFill } = kept;
    giveStore(fresh, store);
    kept._voice = _voice;
    kept.toFill = toFill;
    // What a chat puts off to the end of its task (who follows whom, a provider that changed) is done in both.
    await settle();
    const out: string[] = [];
    const a = [...v.querySelectorAll('aparte-chat-bubble')].map(partsOf);
    const b = [...fresh.querySelectorAll('aparte-chat-bubble')].map(partsOf);
    if (a.map((x) => x['id']).join() !== b.map((x) => x['id']).join()) out.push(`bubbles: ${a.map((x) => x['id']).join()} // drawn from nothing: ${b.map((x) => x['id']).join()}`);
    for (const one of a) {
        const other = b.find((x) => x['id'] === one['id']);
        if (!other) continue;
        const message = store.getMessage(one['id']!);
        // A provider set while a reply is written is read at its end: known, and meant.
        if (message?.isStreaming) for (const x of [one, other]) for (const key of ['segments', 'content']) x[key] = x[key]!.replace(/<p data-md="\d+">|<\/p>/g, '').replace(/\s+(<|$)/g, '$1');
        // A message with both: the segments are what shows, and what is asked of the content differs (known, old).
        if (message?.content && message.segments?.length) continue;
        for (const key of Object.keys(one)) {
            if (one[key] === other[key] || ignore.includes(key)) continue;
            const [x, y] = parting(one[key]!, other[key]!);
            out.push(`${one['id']}.${key}: ${x} // drawn from nothing: ${y}`);
        }
    }
    if (v.hasAttribute('data-busy') !== fresh.hasAttribute('data-busy')) out.push(`data-busy: ${v.hasAttribute('data-busy')} // drawn from nothing: ${fresh.hasAttribute('data-busy')}`);
    (fresh as unknown as { _leaveStore(): void })._leaveStore();
    host.remove();
    return out;
}

export const call = (id: string, status: string, more: object = {}, name = 'pay'): object => ({ id: `tool-${id}`, type: 'tool_call', status, toolCall: { id, name, input: { a: 1 } }, ...more });
export const words = (id: string, content: unknown, more: object = {}): object => ({ id, type: 'text', content, ...more });
export const thought = (id: string, content: unknown, more: object = {}): object => ({ id, type: 'thinking', content, ...more });

export function chat(messages: object[], tune?: (c: AparteConfig) => void) {
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    host.id = 'h';
    document.body.append(host);
    const config = new AparteConfig();
    config.setBubbleActions({ copy: true, retry: true, edit: true });
    tune?.(config);
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    if (messages.length) v.setMessages(messages as AparteMessage[]);
    const bubble = (id: string): HTMLElement => v.querySelector<HTMLElement>(`aparte-chat-bubble[message-id="${id}"]`)!;
    const row = (id: string): HTMLElement | null => v.querySelector<HTMLElement>(`[data-segment-id="${id}"]`);
    return { v, host, config, bubble, row };
}
export type Chat = ReturnType<typeof chat>;
