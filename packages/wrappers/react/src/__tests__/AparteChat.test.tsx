import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { AparteChat } from '../components/AparteChat';
import { registerAllComponents, resolveConfig, aparteGlobalConfig, AparteConfig, type AparteChatImperativeApi } from '@aparte/core';
import type { AparteMessage } from '@aparte/core';
import { AparteConversationManager } from '@aparte/core';
import type { AparteConversation, AparteStorageAdapter } from '@aparte/core';

/**
 * The smallest thing the conversation lifecycle needs: somewhere to put a
 * conversation. Without a manager on the resolved config the controller runs in
 * degraded mode — the optimistic user bubble still appears and NOTHING is created —
 * so `onConversationCreated` can only be asserted with one registered.
 */
async function memoryManager(): Promise<AparteConversationManager> {
    const store = new Map<string, AparteConversation>();
    const adapter: AparteStorageAdapter = {
        async loadAll() { return [...store.values()]; },
        async save(c) { store.set(c.id, c); },
        async delete(id) { store.delete(id); },
    };
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    return manager;
}

// Ensure components are registered
registerAllComponents();

/**
 * jsdom implements no `URL.revokeObjectURL`, and core's revoker is written to skip
 * when there is none — so the attachment tests have to install one, and take it back
 * out afterwards rather than leave the page half-implemented for the next test.
 */
function stubRevokeObjectURL() {
    const revoke = vi.fn();
    (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL = revoke;
    return revoke;
}
afterEach(() => { delete (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL; });

// Mock scrollToBottom and other browser APIs
if (typeof window !== 'undefined') {
    if (!('scrollToBottom' in HTMLElement.prototype)) {
        (HTMLElement.prototype as any).scrollToBottom = vi.fn();
    }

    // Stub requestAnimationFrame to avoid async leaks
    window.requestAnimationFrame = (callback) => setTimeout(callback, 0) as any;
    window.cancelAnimationFrame = (id) => clearTimeout(id);

    // Stub ResizeObserver if not present
    if (!window.ResizeObserver) {
        window.ResizeObserver = class {
            observe() { }
            unobserve() { }
            disconnect() { }
        } as any;
    }
}

describe('AparteChat React Wrapper', () => {
    const mockMessages: AparteMessage[] = [
        { id: '1', role: 'user', content: 'Hello', timestamp: Date.now() },
        { id: '2', role: 'assistant', content: 'Hi there!', timestamp: Date.now() + 1000 },
    ];

    const mockOnMessageSent = vi.fn();

    beforeEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it('overlayComposer puts overlay-composer on the shell; off by default', () => {
        const on = render(<AparteChat messages={[]} overlayComposer />);
        expect(on.container.querySelector('[data-aparte-chat]')!.hasAttribute('overlay-composer')).toBe(true);
        const off = render(<AparteChat messages={[]} />);
        expect(off.container.querySelector('[data-aparte-chat]')!.hasAttribute('overlay-composer')).toBe(false);
    });

    it('renders correct number of messages', () => {
        const { container } = render(
            <AparteChat messages={mockMessages} onMessageSent={mockOnMessageSent} />,
        );

        const bubbles = container.querySelectorAll('aparte-chat-bubble');
        expect(bubbles.length).toBe(2);
        expect(bubbles[0].getAttribute('message-id')).toBe('1');
        expect(bubbles[1].getAttribute('message-id')).toBe('2');
    });

    it('an uncontrolled <AparteChat> (no messages prop) keeps what it appended across re-renders', async () => {
        // The omitted-prop default used to be a fresh `[]` on every render: the
        // parent-push effect compared it by identity, applied the empty list on every
        // render — wiping the thread the host had just appended — and looped.
        const ref = React.createRef<AparteChatImperativeApi>();
        const { container, rerender } = render(<AparteChat ref={ref} onMessageSent={mockOnMessageSent} />);
        await act(async () => {
            ref.current?.appendMessage({ id: 'u1', role: 'user', content: 'kept', timestamp: 1 });
        });
        rerender(<AparteChat ref={ref} onMessageSent={mockOnMessageSent} placeholder="again" />);
        rerender(<AparteChat ref={ref} onMessageSent={mockOnMessageSent} placeholder="and again" />);
        expect(container.querySelectorAll('aparte-chat-bubble').length).toBe(1);
        expect(ref.current?.getMessages().map((m) => m.id)).toEqual(['u1']);
    });

    it('exposes getViewport() on the handle (cross-wrapper accessor)', () => {
        const ref = React.createRef<AparteChatImperativeApi>();
        const { container } = render(<AparteChat ref={ref} messages={[]} />);
        const viewport = ref.current?.getViewport();
        expect(viewport).not.toBeNull();
        expect(viewport).toBe(container.querySelector('aparte-chat-viewport'));
    });

    it('shows emptyState inside the viewport when there are no messages, hides it once populated', () => {
        const { container, rerender } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} emptyState={<div className="welcome">say hi</div>} />,
        );
        expect(container.querySelector('aparte-chat-viewport .welcome')).not.toBeNull();
        rerender(
            <AparteChat messages={mockMessages} onMessageSent={mockOnMessageSent} emptyState={<div className="welcome">say hi</div>} />,
        );
        expect(container.querySelector('.welcome')).toBeNull();
    });

    it('adds the --auto-center modifier + data-aparte-empty only while centerWhenEmpty and empty', () => {
        const { container, rerender } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} centerWhenEmpty />,
        );
        const box = container.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        // First message → the empty flag drops (the composer slides to the bottom).
        rerender(<AparteChat messages={mockMessages} onMessageSent={mockOnMessageSent} centerWhenEmpty />);
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
    });

    it('never opts in when centerWhenEmpty is off (default)', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} />,
        );
        const box = container.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(false);
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
    });

    // Attachments are opt-in across core and all four wrappers: the picker is only
    // honest when the host consumes `detail.files` (an AparteClient does; a
    // hand-rolled loop must). Same three assertions in every wrapper's suite so a
    // divergence in one of them fails the gate.
    it('mounts no attachment primitives by default', () => {
        const { container } = render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} />);
        expect(container.querySelector('aparte-composer-add-attachment')).toBeNull();
        expect(container.querySelector('aparte-composer-attachments')).toBeNull();
    });

    // Parity with core's <aparte-chat>, whose default composition ships the presenter:
    // the approval gate and requestUserInput() ask through it, so a wrapper without one
    // could not honour either — and the "no presenter" warning named a tag this wrapper
    // never renders.
    it('renders the elicitation presenter inside the host by default, before the composer', () => {
        const { container } = render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} />);
        const host = container.querySelector('[data-aparte-chat]')!;
        const presenter = host.querySelector(':scope > aparte-elicitation');
        expect(presenter).not.toBeNull();
        expect(presenter!.nextElementSibling!.tagName.toLowerCase()).toBe('aparte-composer');
    });

    it('omits the presenter with elicitation={false}', () => {
        const { container } = render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} elicitation={false} />);
        expect(container.querySelector('aparte-elicitation')).toBeNull();
    });

    // A utility-first app sizes the chat column from JSX; core's own class must survive.
    it('merges className and style onto the root element', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} className="flex-1 min-h-0" style={{ minHeight: 4 }} />,
        );
        const host = container.querySelector('[data-aparte-chat]') as HTMLElement;
        expect(host.classList.contains('aparte-chat-container')).toBe(true);
        expect(host.classList.contains('flex-1')).toBe(true);
        expect(host.classList.contains('min-h-0')).toBe(true);
        expect(host.style.minHeight).toBe('4px');
    });

    it('mounts the picker and the chips strip with attachments', () => {
        const { container } = render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} attachments />);
        expect(container.querySelector('.aparte-composer-shell > aparte-composer-attachments')).not.toBeNull();
        const row = container.querySelector('.aparte-composer-row')!;
        expect(row.firstElementChild!.tagName.toLowerCase()).toBe('aparte-composer-add-attachment');
    });

    it('leaves a custom composer alone even with attachments', () => {
        const { container } = render(
            <AparteChat
                messages={[]}
                onMessageSent={mockOnMessageSent}
                attachments
                composer={<div className="mine"><aparte-composer-input /></div>}
            />,
        );
        expect(container.querySelector('.mine')).not.toBeNull();
        expect(container.querySelector('aparte-composer-add-attachment')).toBeNull();
    });

    // Parity across the four wrappers: an empty assistant message with NO status is
    // a reply on its way, so the bubble must render as in-flight (waiting indicator,
    // no action bar) instead of as a finished, empty answer. One rule, core's
    // `isAwaitingReply`, asserted in all four suites so it can't drift.
    it('marks an empty assistant message (no status) as awaiting a reply', () => {
        const { container } = render(
            <AparteChat messages={[{ id: 'a1', role: 'assistant', content: '', timestamp: 0 }]} />,
        );
        const bubble = container.querySelector('aparte-chat-bubble[message-id="a1"]')!;
        expect(bubble.getAttribute('streaming')).toBe('');
    });

    it('feeds a custom bubble from injectTokenStream (state is the wrapper contract)', async () => {
        // A custom bubble gets NO imperative push: the viewport looks bubbles up by
        // `message-id` (or `data-aparte-bubble`), and a user-rendered node has
        // neither. In a wrapper that is by design — the bubble re-renders from the
        // message list. Which only works because streamTokens now syncs that list;
        // before, the DOM had the reply and React state still had `content: ''`.
        const ref = React.createRef<AparteChatImperativeApi>();
        const { container } = render(
            <AparteChat
                ref={ref}
                messages={[{ id: 'a1', role: 'assistant', content: '', timestamp: 0 }]}
                renderBubble={(m) => <div className="mine">{m.content}</div>}
            />,
        );
        expect(container.querySelector('.mine')?.textContent).toBe('');

        await act(async () => {
            await ref.current?.injectTokenStream('a1', (async function* () {
                yield 'Hel'; yield 'lo';
            })());
        });

        expect(container.querySelector('.mine')?.textContent).toBe('Hello');
    });

    it('renders a custom bubble via renderBubble in place of the native one', () => {
        const { container } = render(
            <AparteChat
                messages={mockMessages}
                onMessageSent={mockOnMessageSent}
                renderBubble={(m) => (
                    <div className="my-bubble" data-id={m.id} data-role={m.role}>{m.content}</div>
                )}
            />,
        );

        // Native bubble is replaced entirely.
        expect(container.querySelectorAll('aparte-chat-bubble').length).toBe(0);
        const custom = container.querySelectorAll('.my-bubble');
        expect(custom.length).toBe(2);
        expect(custom[0].getAttribute('data-id')).toBe('1');
        expect(custom[0].textContent).toBe('Hello');
        expect(custom[1].getAttribute('data-role')).toBe('assistant');
    });

    it('re-renders the custom bubble when the message content changes (streaming channel)', () => {
        const { container, rerender } = render(
            <AparteChat
                messages={[{ id: '1', role: 'assistant', content: 'Hel', timestamp: 0 }]}
                onMessageSent={mockOnMessageSent}
                renderBubble={(m) => <div className="my-bubble">{m.content}</div>}
            />,
        );
        expect(container.querySelector('.my-bubble')?.textContent).toBe('Hel');

        // The host updates the reactive message list per token; simulate that.
        rerender(
            <AparteChat
                messages={[{ id: '1', role: 'assistant', content: 'Hello world', timestamp: 0 }]}
                onMessageSent={mockOnMessageSent}
                renderBubble={(m) => <div className="my-bubble">{m.content}</div>}
            />,
        );
        expect(container.querySelector('.my-bubble')?.textContent).toBe('Hello world');
    });

    it('shows typing status when isTyping is true', () => {
        const { container, rerender } = render(
            <AparteChat messages={[]} isTyping={false} onMessageSent={mockOnMessageSent} />,
        );

        const status = container.querySelector('aparte-chat-status');
        expect(status?.getAttribute('visible')).toBeNull();

        rerender(
            <AparteChat messages={[]} isTyping={true} onMessageSent={mockOnMessageSent} />,
        );

        expect(status?.getAttribute('visible')).toBe('');
        // The word comes from the locale (it was 'Assistant is thinking...' in every language).
        expect(status?.getAttribute('text')).toBe('Typing');
    });

    it('calls onMessageSent with the detail and the event when the composer dispatches aparte-send', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} />,
        );

        const composer = container.querySelector('aparte-composer');
        const detail = { content: 'New message', timestamp: Date.now() };
        const event = new CustomEvent('aparte-send', { detail, bubbles: true, composed: true });

        // In `act`: the send appends the user's message, a state update React wants batched.
        act(() => {
            composer?.dispatchEvent(event);
        });

        expect(mockOnMessageSent).toHaveBeenCalledTimes(1);
        expect(mockOnMessageSent).toHaveBeenCalledWith(detail, event);
    });

    it('forwards the bubbling aparte-action DOM event as the typed onAction prop', () => {
        const onAction = vi.fn();
        const { container } = render(
            <AparteChat messages={mockMessages} onMessageSent={mockOnMessageSent} onAction={onAction} />,
        );
        // A custom bubble action (registerAction with zones: ['bubble']) dispatches
        // aparte-action, which bubbles to the host root — the wrapper surfaces it as onAction.
        const bubble = container.querySelector('aparte-chat-bubble')!;
        bubble.dispatchEvent(new CustomEvent('aparte-action', {
            detail: { actionId: 'share', messageId: '1', role: 'user', zone: 'bubble' },
            bubbles: true, composed: true,
        }));
        expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ actionId: 'share' }), expect.any(CustomEvent));
    });

    it('renders custom composer content in place of the default shell', () => {
        const { container } = render(
            <AparteChat
                messages={[]}
                onMessageSent={mockOnMessageSent}
                composer={<div className="my-custom-composer">custom</div>}
            />,
        );

        const composer = container.querySelector('aparte-composer');
        expect(composer?.querySelector('.my-custom-composer')).not.toBeNull();
        expect(composer?.querySelector('.aparte-composer-shell')).toBeNull();
    });

    it('projects above-composer and the toolbar into the default shell', () => {
        const { container } = render(
            <AparteChat
                messages={[]}
                onMessageSent={mockOnMessageSent}
                aboveComposer={<div className="above-banner">banner</div>}
                toolbar={<>
                    <span className="mode">mode</span>
                    <span className="model" style={{ marginInlineStart: 'auto' }}>model</span>
                </>}
            />,
        );

        // above-composer renders before the composer element.
        const banner = container.querySelector('.above-banner');
        const composer = container.querySelector('aparte-composer');
        expect(banner).not.toBeNull();
        expect(banner!.compareDocumentPosition(composer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // The toolbar lands in core's element, and the DOM order is the placement: the
        // wrapper adds no left/center/right of its own.
        const toolbar = composer!.querySelector('aparte-composer-toolbar');
        expect(toolbar).not.toBeNull();
        expect([...toolbar!.children].map((c) => c.className)).toEqual(['mode', 'model']);
    });

    it('projects emptyState while there are no messages, and drops it on the first', () => {
        // Every example fills this slot and NOTHING proved it — not one unit test in
        // any of the four wrappers, and no browser assertion either. Its contract is two
        // halves ("Replaced by the message list on the first message") and the second is
        // the one that silently rots: a welcome block still showing under a live
        // conversation is the visible bug.
        const { container, rerender } = render(
            <AparteChat
                messages={[]}
                onMessageSent={mockOnMessageSent}
                emptyState={<div className="welcome-block">welcome</div>}
            />,
        );
        expect(container.querySelector('.welcome-block')).not.toBeNull();

        rerender(
            <AparteChat
                messages={[{ id: '1', role: 'user', content: 'hi', timestamp: 0 }]}
                onMessageSent={mockOnMessageSent}
                emptyState={<div className="welcome-block">welcome</div>}
            />,
        );
        expect(container.querySelector('.welcome-block')).toBeNull();
    });

    it('renders no toolbar element at all when no toolbar is given', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} />,
        );
        const composer = container.querySelector('aparte-composer');
        // Not "rendered and hidden": absent. An empty row would still be a row in the
        // accessibility tree and in anyone's querySelector.
        expect(composer?.querySelector('aparte-composer-toolbar')).toBeNull();
        expect(composer?.querySelector('.aparte-composer-footer')).toBeNull();
    });

    // `clearMessages(options)` — the bridge used to be zero-arity, so the caller's
    // explicit "don't revoke" arrived as `undefined` and the viewport revoked anyway:
    // every attachment still on screen came back broken. TypeScript cannot see it (a
    // 0-arg function is assignable to a 1-optional-arg signature), so only a run can.
    it('forwards clearMessages options — `revokeAttachments: false` keeps the object URLs', () => {
        const revoke = stubRevokeObjectURL();
        const ref = React.createRef<AparteChatImperativeApi>();
        render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} ref={ref} />);
        act(() => {
            ref.current?.appendMessage({
                id: 'att-1', role: 'user', content: 'look', timestamp: Date.now(),
                attachments: [{ id: 'f1', name: 'a.png', type: 'image/png', url: 'blob:fake-url' }],
            });
        });

        act(() => { ref.current?.clearMessages({ revokeAttachments: false }); });
        expect(revoke).not.toHaveBeenCalled();
    });

    it('clearMessages() with no options still revokes (the documented default)', () => {
        const revoke = stubRevokeObjectURL();
        const ref = React.createRef<AparteChatImperativeApi>();
        render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} ref={ref} />);
        act(() => {
            ref.current?.appendMessage({
                id: 'att-2', role: 'user', content: 'look', timestamp: Date.now(),
                attachments: [{ id: 'f2', name: 'b.png', type: 'image/png', url: 'blob:fake-url-2' }],
            });
        });

        act(() => { ref.current?.clearMessages(); });
        expect(revoke).toHaveBeenCalledWith('blob:fake-url-2');
    });

    it('exposes scrollToBottom via ref', () => {
        const ref = React.createRef<any>();
        render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} ref={ref} />,
        );

        expect(ref.current?.scrollToBottom).toBeDefined();
        ref.current?.scrollToBottom();
    });

    it('forwards a per-instance config so components inside resolve it', () => {
        const cfg = new AparteConfig();
        const { container } = render(
            <AparteChat messages={[]} config={cfg} onMessageSent={mockOnMessageSent} />,
        );
        const host = container.querySelector('[id^="aparte-chat-"]') as HTMLElement;
        expect(resolveConfig(host)).toBe(cfg);
    });

    it('resolves `aparteGlobalConfig` when no config prop is passed', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} />,
        );
        const host = container.querySelector('[id^="aparte-chat-"]') as HTMLElement;
        expect(resolveConfig(host)).toBe(aparteGlobalConfig);
    });

    it('derives an SSR-stable host id from useId (not a random UUID)', () => {
        const { container } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} />,
        );
        const host = container.querySelector('[id^="aparte-chat-"]') as HTMLElement | null;
        expect(host).not.toBeNull();
        // Regression guard: crypto.randomUUID() at render caused hydration mismatch.
        expect(host!.id).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    });

    // ── The three callbacks nothing asserted ─────────────────────────────
    //
    // `messageAppended` and `conversationCreated` were asserted by no test on any of
    // the four wrappers, and `messagesChange` only inside one Angular streaming
    // scenario. The parity guard proves each is declared and dispatched; only a test
    // proves the payload that arrives is the one the JSDoc promises.

    it('calls onMessageAppended with the appended message, and not onMessagesChange', async () => {
        const onMessagesChange = vi.fn();
        const onMessageAppended = vi.fn();
        const ref = React.createRef<AparteChatImperativeApi>();
        render(
            <AparteChat
                ref={ref}
                onMessagesChange={onMessagesChange}
                onMessageAppended={onMessageAppended}
            />,
        );

        await act(async () => {
            ref.current?.appendMessage({ id: 'u1', role: 'user', content: 'hello', timestamp: 1 });
        });

        expect(onMessageAppended).toHaveBeenCalledTimes(1);
        expect(onMessageAppended.mock.calls[0][0]).toMatchObject({ id: 'u1', content: 'hello' });
        // The silence is the contract, not an oversight: echoing the local list back
        // on an append would overwrite a controlled parent's authoritative one and
        // drop the message it pushed in the same tick. `onMessageAppended` is the
        // append-specific signal instead.
        expect(onMessagesChange).not.toHaveBeenCalled();
    });

    it('calls onMessagesChange with the whole path when a message is updated', async () => {
        const onMessagesChange = vi.fn();
        const ref = React.createRef<AparteChatImperativeApi>();
        render(<AparteChat ref={ref} onMessagesChange={onMessagesChange} />);

        await act(async () => {
            ref.current?.appendMessage({ id: 'u1', role: 'user', content: 'draft', timestamp: 1 });
            ref.current?.updateMessage('u1', { content: 'edited' });
        });

        expect(onMessagesChange).toHaveBeenCalledTimes(1);
        const last = onMessagesChange.mock.calls.at(-1)![0] as AparteMessage[];
        expect(last.map((m) => m.id)).toEqual(['u1']);
        expect(last[0]!.content).toBe('edited');
    });

    it('ignores a stale echo of its own list: an older emit coming back does not undo a newer one', async () => {
        // Controlled mode: the chat emits, the parent stores, the prop comes back. When the
        // parent's render lands late — WebKit commits React after the host's next frame — the
        // prop that arrives is an EARLIER emit, and applying it rolled the reply back: the
        // host then built its next writes on the stale list, and a finished reply lost its
        // text and its tool rows for good.
        const emitted: AparteMessage[][] = [];
        const onMessagesChange = (m: AparteMessage[]) => { emitted.push(m); };
        const ref = React.createRef<AparteChatImperativeApi>();
        const initial: AparteMessage[] = [{ id: 'u1', role: 'user', content: 'v0', timestamp: 1 }];
        const { rerender } = render(<AparteChat ref={ref} messages={initial} onMessagesChange={onMessagesChange} />);
        await act(async () => { ref.current?.updateMessage('u1', { content: 'v1' }); });
        await act(async () => { ref.current?.updateMessage('u1', { content: 'v2' }); });
        expect(emitted).toHaveLength(2);

        await act(async () => { rerender(<AparteChat ref={ref} messages={emitted[0]!} onMessagesChange={onMessagesChange} />); });
        expect(ref.current!.getMessages()[0]!.content).toBe('v2');

        // A list the PARENT made is still the parent's word.
        const own: AparteMessage[] = [{ id: 'p1', role: 'user', content: 'from the parent', timestamp: 2 }];
        await act(async () => { rerender(<AparteChat ref={ref} messages={own} onMessagesChange={onMessagesChange} />); });
        expect(ref.current!.getMessages().map((m) => m.id)).toEqual(['p1']);
    });

    it('applies a list the parent restores, even one the chat reported earlier (a reopened conversation)', async () => {
        const emitted: AparteMessage[][] = [];
        const onMessagesChange = (m: AparteMessage[]) => { emitted.push(m); };
        const ref = React.createRef<AparteChatImperativeApi>();
        const initial: AparteMessage[] = [{ id: 'u1', role: 'user', content: 'v0', timestamp: 1 }];
        const chat = (messages: AparteMessage[]) => <AparteChat ref={ref} messages={messages} onMessagesChange={onMessagesChange} />;
        const { rerender } = render(chat(initial));
        await act(async () => { ref.current?.updateMessage('u1', { content: 'v1' }); });
        const saved = emitted[0]!;
        await act(async () => { rerender(chat(saved)); });
        // A new conversation, then the first one reopened from where the parent kept it.
        await act(async () => { rerender(chat([])); });
        expect(ref.current!.getMessages()).toEqual([]);
        await act(async () => { rerender(chat(saved)); });
        expect(ref.current!.getMessages().map((m) => m.content)).toEqual(['v1']);
    });

    it('keeps a reply driven through the imperative API whatever earlier emit the parent hands back (#97)', async () => {
        // The issue's sequence: a host streams a tool call then a reply through the ref,
        // some steps emit and some (the append) do not, and the parent's echoes land late.
        const emitted: AparteMessage[][] = [];
        const onMessagesChange = (m: AparteMessage[]) => { emitted.push(m); };
        const ref = React.createRef<AparteChatImperativeApi>();
        const seed: AparteMessage[] = [{ id: 'u1', role: 'user', content: 'read it', timestamp: 1 }];
        const { rerender } = render(<AparteChat ref={ref} messages={seed} onMessagesChange={onMessagesChange} />);
        await act(async () => {
            const api = ref.current!;
            api.appendMessage({ id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
            api.addSegment({ id: 'tool-c1', type: 'tool_call', status: 'pending', toolCall: { id: 'c1', name: 'read_file', input: {} } } as never);
            api.updateSegment('tool-c1', { status: 'resolved', result: 'ok' } as never);
            api.addSegment({ id: 't1', type: 'text', content: '' } as never);
            api.appendToSegment('t1', 'Do');
            api.appendToSegment('t1', 'ne');
            api.appendToSegment('t1', '.');
            api.updateMessage('a1', { status: 'completed' });
        });
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        const finished = () => {
            const reply = ref.current!.getMessages().find((m) => m.id === 'a1')!;
            expect(reply.status).toBe('completed');
            expect(reply.segments!.map((s) => s.id)).toEqual(['tool-c1', 't1']);
            expect((reply.segments![1] as { content?: string }).content).toBe('Done.');
        };
        finished();
        expect(emitted.length).toBeGreaterThan(0);

        // Every list the chat emitted, handed back in turn — none of them undoes the reply.
        for (const echo of [...emitted]) {
            await act(async () => { rerender(<AparteChat ref={ref} messages={echo} onMessagesChange={onMessagesChange} />); });
            finished();
        }
    });

    it('calls onConversationCreated on the first send once a manager is registered', async () => {
        const cfg = new AparteConfig();
        cfg.setConversationManager(await memoryManager());
        const onConversationCreated = vi.fn();
        const { container } = render(
            <AparteChat messages={[]} config={cfg} onConversationCreated={onConversationCreated} />,
        );

        // Creation is async (the adapter is): wait for the callback, not for a delay — inside
        // `act`, since what it sets in state lands while the test waits.
        await act(async () => {
            container.querySelector('aparte-composer')!.dispatchEvent(
                new CustomEvent('aparte-send', {
                    detail: { content: 'first message' },
                    bubbles: true, composed: true,
                }),
            );
            await vi.waitFor(() => expect(onConversationCreated).toHaveBeenCalledTimes(1));
        });
        expect(typeof onConversationCreated.mock.calls[0][0]).toBe('string');
    });
});

describe('AparteChat while a conversation is on its way', () => {
    const mockOnMessageSent = vi.fn();
    it('draws the wait, is not empty, and disables the composer while `loading`', () => {
        const { container, rerender } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} centerWhenEmpty loading />,
        );
        const box = container.querySelector('.aparte-chat-container') as HTMLElement;
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
        expect(container.querySelector('aparte-chat-viewport')?.getAttribute('loading')).toBe('');
        expect(container.querySelector('.aparte-viewport-loading')).not.toBeNull();
        expect(container.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Loading the conversation');
        expect(container.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);

        rerender(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} centerWhenEmpty />);
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        expect(container.querySelector('aparte-chat-viewport')?.hasAttribute('loading')).toBe(false);
        expect(container.querySelector('.aparte-viewport-loading')).toBeNull();
        expect(container.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(false);
    });

    it('says the wait and the typing line in the language the config switches to', () => {
        const config = new AparteConfig();
        const { container } = render(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} config={config} loading />);
        act(() => config.setLocale({ ...config.getLocale(), loadingConversation: 'Chargement de la conversation', typing: 'Réflexion en cours' }));
        expect(container.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Chargement de la conversation');
        expect(container.querySelector('aparte-chat-status')?.getAttribute('text')).toBe('Réflexion en cours');
    });

    it('keeps a disabled the consumer set once the wait ends', () => {
        const { container, rerender } = render(
            <AparteChat messages={[]} onMessageSent={mockOnMessageSent} disabled loading />,
        );
        rerender(<AparteChat messages={[]} onMessageSent={mockOnMessageSent} disabled />);
        expect(container.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);
    });
});

/*
 * The binding's `afterRender` is the helper that runs in a hidden tab. Its own test pins the
 * helper; this one pins that <AparteChat> hands it to the host, so a frame-only callback
 * restored here (a merge, a refactor) fails a test: a version count from a branch switch, or a
 * compaction's save, would wait for the reader to come back to the tab.
 */
describe('<AparteChat> in a hidden tab', () => {
    afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); cleanup(); });

    it('still writes a branch switch\'s version counts, with no frame to wait for', () => {
        const messages: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'Hi', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: 'Hello', timestamp: 2 },
        ];
        const { container } = render(<AparteChat messages={messages} />);
        vi.useFakeTimers();
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);   // never fires
        const bubble = container.querySelector('aparte-chat-bubble[message-id="a1"]') as HTMLElement & { setSiblings(count: number, index: number): void };
        const setSiblings = vi.spyOn(bubble, 'setSiblings');
        act(() => {
            container.querySelector('aparte-chat-viewport')!.dispatchEvent(new CustomEvent('aparte-path-changed', {
                detail: { messages, siblings: [{ id: 'a1', count: 2, index: 1 }] },
            }));
        });
        act(() => { vi.runAllTimers(); });
        expect(setSiblings).toHaveBeenCalledWith(2, 1);
    });
});

describe('<AparteChat> with a transcript the parent owns', () => {
    beforeEach(() => { cleanup(); });

    // A compaction target backed by the app's store, or a controlled `messages` prop, writes a
    // checkpoint through the PARENT's list — never through the host's `updateMessage`. The
    // checkpoint goes on the first kept message, which is almost never the last, and the host
    // used to re-sync only the last message of a list it had already drawn.
    it('draws a checkpoint the parent writes onto a message that is not the last, and takes it off again', () => {
        const messages: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'Hi', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: 'Hello', timestamp: 2, status: 'completed' },
            { id: 'u2', role: 'user', content: 'Again', timestamp: 3 },
            { id: 'a2', role: 'assistant', content: 'Hello again', timestamp: 4, status: 'completed' },
        ];
        const { container, rerender } = render(<AparteChat messages={messages} />);
        const separator = () => container.querySelector('aparte-chat-bubble[message-id="u2"] > .aparte-checkpoint');
        expect(separator()).toBeNull();

        rerender(<AparteChat messages={messages.map((m) => (m.id === 'u2'
            ? { ...m, contextSummary: { summary: 'A greeting.', count: 2, createdAt: 10 } }
            : m))} />);
        expect(separator()?.textContent).toContain('2 messages summarised for the model');

        rerender(<AparteChat messages={messages} />);
        expect(separator()).toBeNull();
    });
});

describe('typeToFocus', () => {
    afterEach(cleanup);

    it('writes nothing for the default and the value for the two others', () => {
        const composerOf = (c: HTMLElement) => c.querySelector('aparte-composer')!;
        const { container, rerender } = render(<AparteChat messages={[]} onMessageSent={() => {}} />);
        expect(composerOf(container).hasAttribute('type-to-focus')).toBe(false);

        rerender(<AparteChat messages={[]} onMessageSent={() => {}} typeToFocus="page" />);
        expect(composerOf(container).getAttribute('type-to-focus')).toBe('page');

        rerender(<AparteChat messages={[]} onMessageSent={() => {}} typeToFocus="off" />);
        expect(composerOf(container).getAttribute('type-to-focus')).toBe('off');

        rerender(<AparteChat messages={[]} onMessageSent={() => {}} typeToFocus="chat" />);
        expect(composerOf(container).hasAttribute('type-to-focus')).toBe(false);
    });
});

describe('editLastKey', () => {
    afterEach(cleanup);

    it('reaches the composer as edit-last-key="off", and goes when back on', () => {
        const composerOf = (c: HTMLElement) => c.querySelector('aparte-composer')!;
        const { container, rerender } = render(<AparteChat messages={[]} onMessageSent={() => {}} />);
        expect(composerOf(container).hasAttribute('edit-last-key')).toBe(false);
        rerender(<AparteChat messages={[]} onMessageSent={() => {}} editLastKey="off" />);
        expect(composerOf(container).getAttribute('edit-last-key')).toBe('off');
        rerender(<AparteChat messages={[]} onMessageSent={() => {}} editLastKey="on" />);
        expect(composerOf(container).hasAttribute('edit-last-key')).toBe(false);
    });
});

describe('stopKey', () => {
    afterEach(cleanup);

    it('reaches the composer as stop-key, and goes when unset', () => {
        const composerOf = (c: HTMLElement) => c.querySelector('aparte-composer')!;
        const { container, rerender } = render(<AparteChat messages={[]} onMessageSent={() => {}} />);
        expect(composerOf(container).hasAttribute('stop-key')).toBe(false);
        rerender(<AparteChat messages={[]} onMessageSent={() => {}} stopKey="Escape" />);
        expect(composerOf(container).getAttribute('stop-key')).toBe('Escape');
        rerender(<AparteChat messages={[]} onMessageSent={() => {}} />);
        expect(composerOf(container).hasAttribute('stop-key')).toBe(false);
    });
});
