/**
 * An app that keeps one list of messages per conversation, and gives a wrapper the conversation and
 * its list in one render. The five wrapper components play this same story, a copy in each package
 * since each checks its own types, so none can keep a defect the others lost.
 *
 * The list came first: the chat then saved what it saw, which was that list, into the conversation
 * it was LEAVING. A reply being written was lost, the other conversation's messages and title went
 * in its place, and the model read them once it was opened again.
 */
import { expect, vi } from 'vitest';
import { AparteClient, AparteConfig, AparteConversationManager } from '@aparte/core';
import type { AparteConversation, AparteMessage } from '@aparte/core';

/** A chat as the app holds it: what every wrapper's imperative API offers. */
interface Chat { getMessages(): AparteMessage[]; getConversationId(): string | null }

const said = (m: AparteMessage): string =>
    `${m.role}: ${(m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || m.content}${m.interrupted ? ` (cut by the ${m.interrupted})` : ''}`;

export async function aListPerConversation(mount: (config: AparteConfig) => Promise<{
    root: ParentNode;
    chat: () => Chat;
    /** Change the conversation and its list in one render. */
    open: (id: string | null) => Promise<unknown>;
}>): Promise<void> {
    const disk = new Map<string, string>();
    const manager = new AparteConversationManager({
        loadAll: async () => [...disk.values()].map((c) => JSON.parse(c) as AparteConversation),
        save: async (c) => { disk.set(c.id, JSON.stringify(c)); },
        delete: async (id) => { disk.delete(id); },
    });
    await manager.init();
    const config = new AparteConfig();
    config.setConversationManager(manager);
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setKeyProvider(() => 'k');
    const replies: { read: string; say(text: string): void; end(): void }[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: { messages: unknown[] }) => new ReadableStream({
            start(out) {
                replies.push({
                    read: JSON.stringify(request.messages),
                    say: (delta) => { try { out.enqueue({ type: 'text', delta }); } catch { /* cut */ } },
                    end: () => { try { out.enqueue({ type: 'done' }); out.close(); } catch { /* cut */ } },
                });
            },
        }),
    } as never);
    const client = new AparteClient({ config });
    client.start();
    const { root, chat, open } = await mount(config);

    /** What the disk has: the path on screen, the versions, which here say the same, and the title. */
    const kept = (id: string): string[] => {
        const c = JSON.parse(disk.get(id)!) as AparteConversation;
        const path = c.messages.map(said);
        expect(c.tree!.messages.map((n) => said(n.message)), 'the tree and the list agree').toEqual(path);
        return [c.title, ...path];
    };
    const ask = async (question: string, reply: string, whole: boolean): Promise<string> => {
        const at = replies.length;
        const composer = root.querySelector('aparte-composer')!;
        composer.dispatchEvent(new CustomEvent('aparte-send', {
            bubbles: true, composed: true, detail: { content: question, targetId: composer.getAttribute('target') ?? undefined, timestamp: 1 },
        }));
        await vi.waitFor(() => expect(replies).toHaveLength(at + 1));
        replies[at]!.say(reply);
        if (whole) replies[at]!.end();
        await vi.waitFor(() => expect(chat().getMessages().map(said).at(-1)).toBe(`assistant: ${reply}`));
        await settle();
        return chat().getConversationId()!;
    };

    // At rest, then a new chat: a list left empty wiped the messages of the one left.
    const first = await ask('one', 'AAA', true);
    await open(null);
    await settle();
    expect(kept(first)).toEqual(['one', 'user: one', 'assistant: AAA']);

    // Mid-reply, to another conversation: on the disk as it stands, then to its end, under its own title.
    const second = await ask('two', 'BBB', false);
    await open(first);
    await settle();
    expect(kept(second)).toEqual(['two', 'user: two', 'assistant: BBB (cut by the page)']);
    replies.at(-1)!.say(' whole');
    replies.at(-1)!.end();
    await settle();
    expect(kept(second)).toEqual(['two', 'user: two', 'assistant: BBB whole']);
    expect(chat().getMessages().map(said)).toEqual(['user: one', 'assistant: AAA']);

    // Opened again, the model reads that conversation and nothing of the other.
    await open(second);
    await settle();
    await ask('next', 'NNN', true);
    expect(replies.at(-1)!.read).toContain('BBB whole');
    expect(replies.at(-1)!.read).not.toContain('AAA');
    await open(first);
    await settle();
    expect(kept(first)).toEqual(['one', 'user: one', 'assistant: AAA']);
    expect(kept(second)).toEqual(['two', 'user: two', 'assistant: BBB whole', 'user: next', 'assistant: NNN']);

    // Mid-reply, to a new chat.
    await open(null);
    await settle();
    const third = await ask('three', 'CCC', false);
    await open(null);
    await settle();
    replies.at(-1)!.end();
    await settle();
    expect(kept(third)).toEqual(['three', 'user: three', 'assistant: CCC']);
    expect(chat().getMessages()).toEqual([]);
    client.stop();
}

/** Every render, every save, and the abort of a turn that was cut. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));
