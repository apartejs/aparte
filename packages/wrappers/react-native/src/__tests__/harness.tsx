/** A chat on a phone, with a scripted model and a store in memory. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { ReactNode } from 'react';
import { APARTE_DEFAULT_LOCALE, AparteConversationManager, AparteDirectTransport, AparteLogicConfig } from '@aparte/core/logic';
import type { AparteChatSession, AparteLocale, AparteToolCallSegment } from '@aparte/core/logic';
import { createScenarioProvider } from '@aparte/provider-scenario';
import { AparteChat, keyValueStorage, useChatSession, type AparteChatProps, type AparteKeyValue } from '../index.js';

/** The words on the screen, by their key. A test writes none of them: they are the dictionary's to change. */
export const W = APARTE_DEFAULT_LOCALE as Required<AparteLocale>;
export const asks = (tool: string, agent?: string): string =>
    (agent ? W.approvalAskBy : W.approvalAsk).replace('{tool}', tool).replace('{agent}', agent ?? '');
/** The line of a tool: its name, and what became of it. */
export const row = (tool: string, state: string): RegExp => new RegExp(`^${tool}\\s+${state}$`);

export const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
export const settle = async (ms = 30): Promise<void> => { await act(async () => { await wait(ms); }); };

/** A store that answers after `lag` ms. `rows` is its disk. */
export const memory = (lag = 0, rows = new Map<string, string>()): AparteKeyValue & { rows: Map<string, string> } => ({
    rows,
    getItem: async (key) => { await wait(lag); return rows.get(key) ?? null; },
    setItem: async (key, value) => { await wait(lag); rows.set(key, value); },
    removeItem: async (key) => { await wait(lag); rows.delete(key); },
});
export const managerOn = (store: AparteKeyValue): AparteConversationManager => new AparteConversationManager(keyValueStorage(store));
/** What is on the disk at this moment: the app is killed here, and nothing else is told. */
export const killed = (store: { rows: Map<string, string> }): ReturnType<typeof memory> => memory(1, new Map(store.rows));
export const only = (store: { rows: Map<string, string> }): string => (JSON.parse(store.rows.get('aparte:index') ?? '[]') as string[])[0]!;
export const onDisk = (store: { rows: Map<string, string> }): string => [...store.rows.values()].join('\n');

export interface Bench {
    pacing?: 'instant' | { chunk: number; delay: number };
    /** Each run of the `weather` tool. */
    onRun?(): void;
    /** Each request to the model, by the signal that cuts it. */
    signals?: AbortSignal[];
}
export function config({ pacing = 'instant', onRun, signals }: Bench = {}): AparteLogicConfig {
    const made = new AparteLogicConfig();
    const provider = createScenarioProvider({
        pacing,
        scenarios: {
            default: '# Hello\n\nA reply with **bold** and [bad](javascript:alert(1)) [good](https://apartejs.dev).\n\nEnd.',
            slow: { when: /slow/i, turn: [{ wait: 60 }, { text: 'Start. ' }, { wait: 5000 }, { text: 'End.' }] },
            soon: { when: /soon/i, turn: [{ text: 'Start. ' }, { wait: 150 }, { text: 'End.' }] },
            thinks: { when: /think/i, turn: [{ thinking: 'Because of the wind.' }, { text: 'Yes.' }] },
            length: { when: /cut short/i, turn: [{ text: 'As long as' }, { finishReason: 'length' }] },
            weather: { when: /weather/i, turn: [{ text: 'Let me look.' }, { tool: 'weather', input: { city: 'Lille' } }] },
            answer: { after: 'weather', turn: 'It is 14 °C.' },
            down: { when: /down/i, turn: [{ text: 'Half. ' }, { error: 'socket hang up at 10.0.0.1' }] },
        },
    });
    made.registerAIProvider({ ...provider, continueRequest: (request, partial) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }) });
    const direct = new AparteDirectTransport({ byok: true });
    made.setTransport({
        chat: (which, request, auth, context) => {
            if (context.signal) signals?.push(context.signal);
            return direct.chat(which, request, auth, context);
        },
    });
    made.registerTool(
        { name: 'weather', description: 'The weather', inputSchema: { type: 'object', properties: {} }, needsApproval: true },
        async (call) => {
            onRun?.();
            return { toolCallId: call.id, content: 'grey', structuredContent: { sky: 'grey' } };
        },
    );
    return made;
}

/** An app: a session kept in a conversation, and the chat over it. */
export function App({ store, id = null, hold, bench, ...chat }: { store: AparteKeyValue; id?: string | null; hold?(session: AparteChatSession): void; bench?: Bench } & Partial<AparteChatProps>): ReactNode {
    const session = useChatSession({ config: config(bench), conversation: { manager: managerOn(store), id } });
    hold?.(session);
    return <AparteChat {...chat} session={session} />;
}

export async function say(text: string): Promise<void> {
    await fireEvent.changeText(screen.getByLabelText(W.inputPlaceholder), text);
    await fireEvent.press(screen.getByLabelText(W.sendButton));
}
export const press = async (label: string): Promise<void> => { await fireEvent.press(await screen.findByLabelText(label)); };

/** The phone says the app left the screen, or came back. jest-expo fakes `addEventListener`: its last call is ours. */
export async function appState(state: AppStateStatus): Promise<void> {
    const listeners = (AppState.addEventListener as unknown as jest.Mock).mock.calls as [string, (state: AppStateStatus) => void][];
    await act(async () => {
        listeners.at(-1)![1](state);
        await wait(20);
    });
}
export const toolRow = (session: AparteChatSession): AparteToolCallSegment =>
    session.getMessages().flatMap((message) => message.segments ?? []).find((segment) => segment.type === 'tool_call')!;
