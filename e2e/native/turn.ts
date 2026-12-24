/**
 * A whole turn on a phone: a message, a tool that waits for a yes, the app killed there, opened again on
 * the same storage, the question still there, the yes, the tool run once, the end of the reply.
 *
 * Nothing of aparté but `@aparte/core/logic` and a provider: no element, no renderer.
 */
import {
  AparteConversationManager, AparteDirectTransport, AparteLogicConfig, createChatSession, linkConversation,
  type AparteChatSession, type AparteConversation,
} from '@aparte/core/logic';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';

/** What the phone keeps when the app is killed. */
const rows = new Map<string, string>();
const storage = {
  loadAll: async () => [...rows.values()].map((row) => JSON.parse(row) as AparteConversation),
  save: async (c: AparteConversation) => { rows.set(c.id, JSON.stringify(c)); },
  delete: async (id: string) => { rows.delete(id); },
};
let ran = 0;
/** How many messages each request carried. */
const requests: number[] = [];

/** What an OpenAI-compatible server streams. */
const stream = (...parts: object[]): Response => new Response(new ReadableStream({
  start(out) {
    const text = new TextEncoder();
    for (const part of parts) out.enqueue(text.encode(`data: ${JSON.stringify(part)}\n\n`));
    out.enqueue(text.encode('data: [DONE]\n\n'));
    out.close();
  },
}), { headers: { 'content-type': 'text/event-stream' } });
/** The model asks to pay, then says what the tool answered. */
const model = (async (_url: unknown, init: { body: string }) => {
  const { messages } = JSON.parse(init.body) as { messages: { role: string; content: string }[] };
  requests.push(messages.length);
  const last = messages[messages.length - 1]!;
  if (last.role === 'tool') return stream({ choices: [{ delta: { content: `Done: ${last.content}` }, finish_reason: 'stop' }] });
  return stream(
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'pay', arguments: '{"eur":3}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
  );
}) as unknown as typeof fetch;

/** Open the app: everything is new but the storage. */
export async function openApp(id: string | null) {
  const config = new AparteLogicConfig();
  config.registerAIProvider(createOpenAICompatProvider({ id: 'local', name: 'Local', baseURL: 'https://model.test/v1', models: [{ id: 'm', name: 'M' }] }));
  config.setModelConfig({ defaultProvider: 'local', defaultModel: 'm' });
  config.setTransport(new AparteDirectTransport({ byok: true, fetch: model }));
  config.registerTool(
    { name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true },
    async (call) => { ran++; return { toolCallId: call.id, content: 'paid' }; },
  );
  const session = createChatSession({ config, keyResolver: () => 'k' });
  const manager = new AparteConversationManager(storage);
  await manager.init();
  const link = linkConversation(session, manager, { id });
  return { session, link };
}

const until = (session: AparteChatSession, ok: () => boolean) => new Promise<void>((done) => {
  if (ok()) { done(); return; }
  const off = session.subscribe(() => { if (ok()) { off(); done(); } });
});

/** The turn, as one line `run.mjs` compares. */
export async function proof(): Promise<string> {
  const one = await openApp(null);
  one.session.subscribe(() => { /* a screen reads it */ });
  void one.session.send('Pay 3');
  await until(one.session, () => one.session.getSnapshot().waiting.length === 1);
  await one.link.save();
  const id = one.session.getSnapshot().conversationId;

  // The app is killed here: `one` is never touched again.
  const two = await openApp(id);
  two.session.subscribe(() => { /* a screen reads it */ });
  await two.link.ready;
  await until(two.session, () => two.session.getSnapshot().waiting.length === 1);
  const [asked] = two.session.getSnapshot().waiting;
  const taken = await two.session.answer(asked!.id, { action: 'accept' });
  await until(two.session, () => two.session.getSnapshot().status === 'idle');
  const messages = two.session.getMessages();
  const reply = messages[messages.length - 1]!.segments!.map((s) => (s as { content?: string }).content ?? (s as { status?: string }).status);
  return JSON.stringify({ asked: asked!.origin, taken, ran, requests, roles: messages.map((m) => m.role), reply });
}
