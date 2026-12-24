/**
 * What the example's chat goes through, with its own settings and its own storage, and no screen: a
 * reply stopped, a reply that fails, tried again and read in its first version, and the app killed
 * while a tool waits for a yes.
 */
import { AparteConversationManager, createChatSession, linkConversation, type AparteChatSession } from '@aparte/core/logic';
// By its file: the package's entry draws, and there is nothing to draw on here.
import { keyValueStorage } from './node_modules/@aparte/react-native/dist/storage.js';
import { makeConfig } from './config';

let ran = 0;
/** A phone's store: what is left of the app when it is killed is a copy of it. */
const store = (rows: Map<string, string>) => ({
  getItem: async (key: string) => rows.get(key) ?? null,
  setItem: async (key: string, value: string) => { rows.set(key, value); },
  removeItem: async (key: string) => { rows.delete(key); },
});
function open(): AparteChatSession {
  const session = createChatSession({ config: makeConfig('instant', () => { ran++; }) });
  session.subscribe(() => { /* a screen reads it */ });
  return session;
}
const until = async (ok: () => boolean): Promise<void> => { while (!ok()) await new Promise((next) => setTimeout(next, 1)); };
const lastOf = (session: AparteChatSession) => session.getMessages().at(-1)!;
const read = (session: AparteChatSession): (string | undefined)[] =>
  lastOf(session).segments!.map((part) => (part.type === 'tool_call' ? part.status : (part as { content?: string }).content));

export async function story() {
  const stopped = open();
  const turn = stopped.send('slow');
  await until(() => !!lastOf(stopped)?.segments?.length);
  stopped.stop();
  await turn;

  const failed = open();
  await failed.send('down');
  await failed.retry(lastOf(failed).id);
  const { versions } = failed.can(lastOf(failed).id);
  failed.switchVersion(lastOf(failed).id, 'prev');
  const { versions: before } = failed.can(lastOf(failed).id);

  ran = 0;
  const rows = new Map<string, string>();
  const first = new AparteConversationManager(keyValueStorage(store(rows)));
  await first.init();
  const asking = open();
  linkConversation(asking, first);
  void asking.send('weather');
  await until(() => [...rows.values()].join().includes('awaiting-approval'));

  // Killed here: `asking` is never touched again, and the disk is what it left.
  const disk = new Map(rows);
  const second = new AparteConversationManager(keyValueStorage(store(disk)));
  await second.init();
  const again = open();
  const link = linkConversation(again, second, { id: second.conversations[0]!.id });
  await link.ready;
  await until(() => again.getSnapshot().waiting.length > 0);
  const [wait] = again.getSnapshot().waiting;
  const taken = await again.answer(wait!.id, { action: 'accept' });
  await until(() => again.getSnapshot().status === 'idle');
  await link.save();
  return {
    stopped: { status: stopped.getSnapshot().status, interrupted: lastOf(stopped).interrupted, text: read(stopped) },
    retried: { versions, before },
    killed: { origin: wait!.origin, taken, ran, reply: read(again), onDisk: [...disk.values()].join().includes('14 °C** in Lille') },
  };
}
