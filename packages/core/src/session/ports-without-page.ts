/** What a session asks of the page it runs on, answered where there is none: Node, a worker, a phone. */
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { AparteAttachment } from '../types/models.js';
import type { AparteChatSession, ApartePorts } from '../types/session.js';
import { uuid } from '../utils/uuid.js';
import type { ChatStore } from './chat-store.js';
import type { SessionFiles, SessionPorts } from './ports.js';
import { standIn } from './stand-in.js';

/** `sit`: a page shows this chat from now on, and answers for what only a page can. `null`: none does. */
export interface SeatedPorts extends SessionPorts {
    sit(page: SessionPorts | null): void;
    /** The session these ports are of. */
    of(session: AparteChatSession): void;
}

export function portsWithoutPage(store: ChatStore, { config, id, ports = {} }: { config: AparteLogicConfig; id: string; ports?: ApartePorts | undefined }): SeatedPorts {
    // A tool that asks through `context.target`, as `ask_user` does, and a compactor find this chat by it.
    const nowhere = standIn(store, () => config, () => id);
    const files = filesThrough(ports.readFile);
    let page: SessionPorts | null = null;
    let mine: AparteChatSession | undefined;
    return {
        sit(next) { page = next; },
        of(session) { mine = session; },
        session: () => mine,
        get target() { return page?.target ?? nowhere; },
        // A page draws the picture that was sent: it needs an address.
        get files() { return ports.readFile ? files : page?.files ?? files; },
        chatConfig: () => page?.chatConfig() ?? config,
        chatId: () => page?.chatId() ?? id,
        conversationId: () => store.conversationId ?? undefined,
        canAsk: () => page?.canAsk() ?? false,
        autoReplies: (conversationId) => config.getAutoReply(conversationId),
        emitLifecycleEvent: store.say,
        observe: (event, messageId) => page?.observe(event, messageId) ?? false,
        toolStarting: (name) => page?.toolStarting(name),
        turnDone: () => { /* the model's window is a gauge's to read */ },
        runsElsewhere: () => false,
        warn: ports.warn ?? ((message, ...error) => console.warn(message, ...error)),
    };
}

/** What a `File` of a browser or of Node can do, and a phone's cannot. */
type Readable = File & { arrayBuffer?(): Promise<ArrayBuffer>; text?(): Promise<string> };

/** The files of a chat with no page: read by the app's `readFile`, else by what the file itself can do. */
function filesThrough(readFile: ApartePorts['readFile']): SessionFiles {
    const unreadable = (name: string): Error =>
        new Error(`${name} cannot be read here. Give the session a port that reads files: createChatSession({ ports: { readFile } }).`);
    return {
        attach: (files) => files.map((file): AparteAttachment => {
            const { uri } = file as { uri?: string };
            return {
                id: uuid(), name: file.name, type: file.type || 'application/octet-stream', url: uri ?? '',
                ...(file.size !== undefined ? { size: file.size } : {}),
                // An address is enough to read it again; without one, the file itself is kept.
                ...(uri === undefined ? { blob: file } : {}),
            };
        }),
        reopen: async ({ blob, name, type, url, size }) => {
            // A `File` a store turned into JSON is an empty object.
            if (typeof blob?.size === 'number') return 'name' in blob && blob.type ? blob as File : named(blob, name, type || blob.type);
            if (url && readFile) return { name, type, uri: url, size } as unknown as File;
            // An address that is the file itself. One of the web is not fetched: a retry makes no request the send did not.
            return url && /^data:/i.test(url) ? named(await (await fetch(url)).arrayBuffer(), name, type) : undefined;
        },
        dataUrl: async (file) => {
            if (readFile) return readFile(file, 'dataUrl');
            const bytes = await (file as Readable).arrayBuffer?.();
            if (!bytes) throw unreadable(file.name);
            return `data:${file.type};base64,${base64(new Uint8Array(bytes))}`;
        },
        text: async (file) => {
            const text = readFile ? await readFile(file, 'text') : await (file as Readable).text?.();
            if (text === undefined) throw unreadable(file.name);
            return text;
        },
    };
}

/** Its bytes under the name and the type the message kept: a `Blob`'s own can be neither read nor changed everywhere. */
const named = (bytes: Blob | ArrayBuffer, name: string, type: string): File => ({
    name, type, size: 'size' in bytes ? bytes.size : bytes.byteLength,
    arrayBuffer: async () => ('size' in bytes ? (bytes as Readable).arrayBuffer!() : bytes),
    text: async () => ('size' in bytes ? (bytes as Readable).text!() : new TextDecoder().decode(new Uint8Array(bytes))),
}) as unknown as File;

/** In slices: a call takes only so many arguments. */
function base64(bytes: Uint8Array): string {
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary);
}
