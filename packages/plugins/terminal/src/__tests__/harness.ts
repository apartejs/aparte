/** What the tests of the drawings share: a chat with a reply in it, and its parts by what they are. */
import { registerDefaultRenderers, type AparteMessage, type AparteSegment, type AparteToolCallSegment } from '@aparte/core';

export type Viewport = HTMLElement & {
    appendMessage(message: AparteMessage, options?: { historical?: boolean }): void;
    updateSegment(messageId: string, id: string, updates: Partial<AparteSegment>): void;
    setMessages(messages: AparteMessage[]): void;
    getMessages(): AparteMessage[];
};

export function chat(...messages: AparteMessage[]): Viewport {
    registerDefaultRenderers();
    const viewport = document.createElement('aparte-chat-viewport') as Viewport;
    document.body.append(viewport);
    if (messages.length) viewport.setMessages(messages);
    return viewport;
}

/** A chat whose last reply is being written. */
export function live(message: AparteMessage, ...before: AparteMessage[]): Viewport {
    const viewport = chat(...before);
    viewport.appendMessage({ ...message, status: 'streaming', isStreaming: true });
    return viewport;
}

export const reply = (id: string, ...segments: AparteSegment[]): AparteMessage =>
    ({ id, role: 'assistant', content: '', timestamp: 1, segments }) as AparteMessage;

let ids = 0;
export function call(command: string, more: Partial<AparteToolCallSegment> = {}): AparteToolCallSegment {
    const id = `t${++ids}`;
    return { id, type: 'tool_call', status: 'resolved', toolCall: { id: `c-${id}`, name: 'run_command', input: { command } }, ...more };
}

/** What a run shows, line by line. */
export const lines = (at: Element): string[] => [...at.querySelectorAll('.aparte-terminal-output > div')].map((line) => line.textContent ?? '');
export const run = (at: Element = document.body): HTMLElement => at.querySelector<HTMLElement>('.aparte-terminal-run')!;
export const output = (at: Element = document.body): HTMLElement => at.querySelector<HTMLElement>('.aparte-terminal-output')!;
/** A frame, as the page counts them. */
export const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));

/** jsdom lays nothing out: a box of this height, whose content is `content()` high. */
export function sized(box: HTMLElement, height: number, content: () => number): void {
    Object.defineProperty(box, 'clientHeight', { configurable: true, value: height });
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: content });
}
