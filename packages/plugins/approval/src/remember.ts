/**
 * « Allow in this conversation »: what the person said yes to for the rest of a conversation.
 *
 * In memory, per conversation, and gone with the page. "Always" is the app's to offer: it has a
 * place to write it.
 */
import type { AparteApprovalPolicy, AparteConfig, AparteToolCall, AparteToolCallSegment } from '@aparte/core';
import type { AparteLogicConfig } from '@aparte/core/logic';
import type { ApprovalMode, ToolClass } from './policy.js';

/** A yes given for the rest of a conversation. */
export interface ApprovalGrant {
    readonly conversationId: string;
    /** The tool it was given for. */
    readonly tool: string;
    /** What it covers: the command, the tool's name, or what your own `remember` answered. */
    readonly covers: string;
}

/** `key`: which calls are the same one. `covers`: how a person reads it. */
interface Cover { readonly key: string; readonly covers: string }

/** Core's locale is a closed list of what core draws: the app's own word first, then this table in the chat's language. */
const WORDS = {
    approvalAllowConversation: {
        en: 'Allow in this conversation', fr: 'Autoriser dans cette conversation', de: 'In dieser Unterhaltung erlauben',
        es: 'Permitir en esta conversación', it: 'Consentire in questa conversazione', ja: 'この会話では許可', ko: '이 대화에서 허용',
        pt: 'Permitir nesta conversa', ru: 'Разрешить в этой беседе', zh: '在此对话中允许',
    },
    /** What a yes given to a tool that writes covers. */
    approvalEveryUse: {
        en: 'Every use of {tool}', fr: 'Toutes les utilisations de {tool}', de: 'Jede Nutzung von {tool}',
        es: 'Todos los usos de {tool}', it: 'Tutti gli usi di {tool}', ja: '{tool} のすべての使用', ko: '{tool}의 모든 사용',
        pt: 'Todos os usos de {tool}', ru: 'Любое использование {tool}', zh: '{tool} 的所有使用',
    },
} satisfies Record<string, Record<string, string>>;
function word(config: AparteLogicConfig, key: keyof typeof WORDS): string {
    const locale = config.getLocale() as Record<string, unknown>, table: Record<string, string> = WORDS[key];
    const own = locale[key], { tag } = locale;
    return (typeof own === 'string' && own) || (typeof tag === 'string' && table[tag.split('-')[0]!.toLowerCase()]) || table['en']!;
}

/**
 * The tool by the label its display gives, else by its name. A label may be made from the call, "Edit
 * README.md", and a yes to every use of the tool must not read as a yes to that file: such a label is left out.
 */
function nameOf({ id, name, input }: AparteToolCall, config: AparteLogicConfig): string {
    const label = (config as Partial<AparteConfig>).getToolDisplay?.(name)?.label;
    const saidOf = (given: AparteToolCall['input']): string | undefined => (typeof label === 'function'
        ? label({ id, type: 'tool_call', status: 'awaiting-approval', toolCall: { id, name, input: given } } as AparteToolCallSegment) : label);
    try {
        const said = saidOf(input);
        return (said === saidOf({}) && said?.trim()) || name;
    } catch { return name; }
}

/** An input as one text, whatever order the model wrote its keys in. */
const inOrder = (input: unknown): string => JSON.stringify(input, (_key, value: unknown) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value)) ?? '';

/** The exact command for a tool that runs one, the tool for one that writes, nothing for one in no list. */
function coverOf({ name, input }: AparteToolCall, cls: ToolClass | undefined): Cover | null {
    if (cls === 'write') return { key: name, covers: name };
    if (cls !== 'exec') return null;
    const all = inOrder(input), values = Object.values(input ?? {}), [only] = values;
    return { key: `${name} ${all}`, covers: values.length === 0 ? name : values.length === 1 && typeof only === 'string' && only.trim() ? only : all };
}

/** An exact command is drawn whole above the answers: its button needs one line of it. */
const onOneLine = (text: string): string => {
    const line = text.trim().split('\n', 1)[0]!;
    return line.length > 80 || line !== text.trim() ? `${line.slice(0, 80)}…` : line;
};

/** What the app says a yes covers. A rule that throws offers nothing: the person is asked about this call. */
function ownCover(remember: (call: AparteToolCall) => string | null, call: AparteToolCall): Cover | null {
    try {
        const own = remember(call);
        return own ? { key: own, covers: own } : null;
    } catch (error) {
        console.warn(`[aparte] \`remember\` threw on a call to "${call.name}": no yes for the conversation is offered for it.`, error);
        return null;
    }
}

/** What {@link setupApproval} keeps the yeses with. */
export function createMemory(
    config: AparteLogicConfig,
    remember: true | ((call: AparteToolCall) => string | null) | undefined,
    classify: (name: string) => ToolClass | undefined,
) {
    let given: readonly (ApprovalGrant & Cover)[] = [];
    let warned = false;
    return {
        list: (): readonly ApprovalGrant[] => given.map(({ conversationId, tool, covers }) => ({ conversationId, tool, covers })),
        forget(conversationId?: string): void {
            given = conversationId === undefined ? [] : given.filter((g) => g.conversationId !== conversationId);
        },
        /** `rule`, which asks no more about what the person allowed in the conversation of the call. In `plan`, it says what it always says. */
        over(rule: AparteApprovalPolicy, modeOf: () => ApprovalMode): AparteApprovalPolicy {
            if (!remember) return rule;
            return (call, tool, turn) => {
                const ruling = rule(call, tool, turn);
                if (ruling instanceof Promise || modeOf() === 'plan') return ruling;
                // A tool in no list is asked about by its own `needsApproval`.
                if (ruling ? ruling.verdict !== 'ask' : !tool?.needsApproval) return ruling;
                const cover = remember === true ? coverOf(call, classify(call.name)) : ownCover(remember, call);
                if (!cover) return ruling;
                const conversationId = turn?.conversationId;
                if (!conversationId) {
                    if (!warned) console.warn('[aparte] `remember` offers nothing here: this chat keeps no conversation, so nothing says when "this conversation" ends. Give the config a conversation manager.');
                    warned = true;
                    return ruling;
                }
                const isIt = (g: ApprovalGrant & Cover): boolean => g.conversationId === conversationId && g.key === cover.key;
                if (given.some(isIt)) return { verdict: 'allow' };
                const said = (): string => {
                    if (remember !== true) return cover.covers;
                    return classify(call.name) === 'write' ? word(config, 'approvalEveryUse').replace('{tool}', () => nameOf(call, config)) : onOneLine(cover.covers);
                };
                return {
                    verdict: 'ask',
                    scopes: [{ id: 'conversation', label: () => word(config, 'approvalAllowConversation'), description: said }],
                    granted: () => { if (!given.some(isIt)) given = [...given, { conversationId, tool: call.name, ...cover }]; },
                };
            };
        },
    };
}
