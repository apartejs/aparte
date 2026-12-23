/** What a session asks of the page it runs on, answered where there is none: Node, a worker, a phone. */
import { CONFIG_SLOT } from '../config/config-slot.js';
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { AparteAttachment } from '../types/models.js';
import type { ApartePorts } from '../types/session.js';
import { uuid } from '../utils/uuid.js';
import { offerStore, type ChatStore } from './chat-store.js';
import type { SessionFiles, SessionPorts } from './ports.js';

export function portsWithoutPage(store: ChatStore, { config, ports = {} }: { config: AparteLogicConfig; ports?: ApartePorts | undefined }): SessionPorts {
    // A tool that asks through `context.target`, as `ask_user` does, finds this chat by it: it
    // answers the two questions core asks of an element, whose config and which chat.
    const nowhere = { closest: () => nowhere, parentElement: null, [CONFIG_SLOT]: config };
    offerStore(nowhere, () => store);
    return {
        target: nowhere,
        files: filesThrough(ports.readFile),
        chatConfig: () => config,
        chatId: () => undefined,
        conversationId: () => store.conversationId ?? undefined,
        canAsk: () => false,
        autoReplies: (conversationId) => config.getAutoReply(conversationId),
        emitLifecycleEvent: store.say,
        observe: () => false,
        toolStarting: () => { /* a row is drawn by whoever reads the session */ },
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
            if (blob) return ('name' in blob ? blob : Object.assign(blob, { name })) as File;
            return url && readFile ? { name, type, uri: url, size } as unknown as File : undefined;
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

/** In slices: a call takes only so many arguments. */
function base64(bytes: Uint8Array): string {
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary);
}
