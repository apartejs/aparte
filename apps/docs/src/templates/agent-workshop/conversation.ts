/**
 * What the conversation itself holds, a tab for each: the documents the agent wrote, its sub-agents and
 * its plan. None of it is kept here: it is read in the messages (`items`), so a conversation opened
 * again lists its own.
 */
import { aparteGlobalConfig, getSegmentRenderer, sessionOf, type AparteMessage, type AparteViewItem, type AparteViews, type AparteViewType } from '@aparte/core';
import { artifactDocuments } from '@aparte/plugin-artifacts';
import type { AparteArtifactPanel } from '@aparte/plugin-artifacts/panel';
import '@aparte/plugin-artifacts/panel';
import { planCard } from '@aparte/plugin-cards/plan';
import { subagentOf, type AparteSubagentOpenEventDetail } from '@aparte/plugin-subagents';
import { PLAN_TOOL } from './tools';

/** Tell the pane of the three kinds, and open them from the chat's own buttons. */
export function registerConversationViews(views: AparteViews, chat: HTMLElement): void {
    const messages = (): readonly AparteMessage[] => sessionOf(chat)?.getMessages() ?? [];

    views.registerView(documentKind(chat, messages));
    views.registerView(subagentKind(chat, messages));
    views.registerView(planKind(messages));

    // The card of a document and the line of a sub-agent have an Open button of their own.
    chat.addEventListener('aparte-artifact-open', ({ detail }) => {
        views.open('document', { ...documentItem(detail.documentId, detail.artifact.title), by: 'person' });
    });
    for (const from of [chat, views]) {
        from.addEventListener('aparte-subagent-open', ({ detail }) => { views.open('subagent', { ...subagentItem(detail), by: 'person' }); });
    }
}

// ─── Documents ───────────────────────────────────────────────────────────────

const documentItem = (id: string, title?: string): AparteViewItem => ({ id: `document:${id}`, label: title || 'Document', data: { document: id } });

function documentKind(chat: HTMLElement, messages: () => readonly AparteMessage[]): AparteViewType<{ document?: string }> {
    return {
        id: 'document', label: 'Document', icon: 'file', listed: false,
        items: () => artifactDocuments(messages()).map(({ id, title }) => documentItem(id, title)),
        mount(host, view) {
            const panel: AparteArtifactPanel = document.createElement('aparte-artifact-panel');
            panel.chat = chat;
            panel.setAttribute('document-id', view.data?.document ?? '');
            host.append(panel);
            return { update() {}, destroy: () => panel.remove(), focus: () => panel.focusTitle() };
        },
    };
}

// ─── Sub-agents ──────────────────────────────────────────────────────────────

type Worker = Pick<AparteSubagentOpenEventDetail, 'messageId' | 'agentId' | 'name'>;

const subagentItem = ({ messageId, agentId, name }: Worker): AparteViewItem => ({ id: `subagent:${messageId}:${agentId}`, label: name ?? 'Sub-agent', data: { messageId, agentId } });

function subagentKind(chat: HTMLElement, messages: () => readonly AparteMessage[]): AparteViewType<Worker> {
    return {
        id: 'subagent', label: 'Sub-agent', icon: 'subagent', listed: false,
        items: () => messages().flatMap(({ id: messageId, segments = [] }) => segments.flatMap((segment) => {
            const worker = subagentOf(segment);
            return worker ? [subagentItem({ messageId, agentId: worker.id, name: worker.name })] : [];
        })),
        mount(host, view) {
            const conversation = document.createElement('aparte-subagent-view');
            conversation.className = 'agent-workshop__agent';
            conversation.chat = chat;
            conversation.setAttribute('message-id', view.data?.messageId ?? '');
            conversation.setAttribute('agent-id', view.data?.agentId ?? '');
            host.append(conversation);
            return { update() {}, destroy: () => conversation.remove() };
        },
    };
}

// ─── The plan ────────────────────────────────────────────────────────────────

/** The plan as the agent wrote it last, ticked in place as it goes. */
function planKind(messages: () => readonly AparteMessage[]): AparteViewType {
    const last = (): Record<string, unknown> | null => {
        const calls = messages().flatMap(({ segments = [] }) => segments.flatMap((segment) => (segment.type === 'tool_call' && segment.toolCall.name === PLAN_TOOL.name ? [segment.toolCall.input] : [])));
        return calls.at(-1) ?? null;
    };
    return {
        id: 'plan', label: 'Plan', icon: 'check', unique: true, listed: false,
        items: () => (last() ? [{ id: 'plan', label: 'Plan' }] : []),
        mount(host) {
            const box = document.createElement('div');
            box.className = 'agent-workshop__plan';
            host.append(box);
            const draw = (): void => {
                const plan = last();
                box.replaceChildren(...(plan ? [getSegmentRenderer('card')?.render(planCard.segment(plan, { id: 'the-plan' })) ?? ''] : []));
            };
            draw();
            // Once the chat has written what the call answered.
            const unhear = aparteGlobalConfig.observeRunEvents((event) => { if (event.type === 'tool-resolved') setTimeout(draw, 0); });
            return { update: draw, destroy: unhear };
        },
    };
}
