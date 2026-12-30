import type { TemplateMeta } from '../types';

export default {
    slug: 'agent-workshop',
    title: 'Agent',
    pageTitle: 'Open-source coding agent UI — an aparté template',
    description: 'A coding agent, and beside it the tabs you open: terminals to type in, the page it builds, its files and its changes. It keeps a task list and asks before it writes.',
    order: 2,
    uses: ['views', 'shell', 'browser', 'split', 'tool', 'terminal', 'diff', 'approval', 'approval-mode', 'plan-card', 'subagent-view', 'artifact', 'status-line', 'context-gauge', 'scroll-rail', 'reasoning', 'suggestions', 'header'],
} satisfies TemplateMeta;
