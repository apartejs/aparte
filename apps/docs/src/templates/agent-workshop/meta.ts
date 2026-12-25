import type { TemplateMeta } from '../types';

export default {
    slug: 'agent-workshop',
    title: 'Agent',
    pageTitle: 'Open-source coding agent UI — an aparté template',
    description: 'A coding agent beside its workspace: it keeps a task list as it reads, edits and tests a repository, asks before it writes, and shows its commands, its files and its changes.',
    order: 2,
    uses: ['split', 'tabs', 'tool', 'terminal', 'diff', 'approval', 'approval-mode', 'plan-card', 'subagent-view', 'artifact', 'status-line', 'context-gauge', 'scroll-rail', 'reasoning', 'suggestions', 'header'],
} satisfies TemplateMeta;
