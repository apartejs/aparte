/**
 * The page. It holds no key and no tool: it draws what the server does, and answers for the person
 * when the server asks (the question over the message box, for each write and each command).
 */
import '@aparte/kit/styles.css';
import { aparteGlobalConfig, AparteClient, createAgentStreamRunner } from '@aparte/core/all';
import { setupAparteKit } from '@aparte/kit';
import { setupDiff } from '@aparte/plugin-diff';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
import { setupTerminal } from '@aparte/plugin-terminal';

setupAparteKit();
setupStreamingMarkdownProvider();

// A developer reads what the agent did: each row says Running and Done, and holds something to open.
aparteGlobalConfig.registerToolDisplay('*', { quiet: false, details: true });
aparteGlobalConfig.registerToolDisplay('read_file', { quiet: false, icon: 'file', details: true, summary: ({ toolCall }) => String(toolCall.input['path'] ?? '') });
aparteGlobalConfig.registerToolDisplay('write_file', { quiet: false, icon: 'edit', summary: ({ toolCall }) => String(toolCall.input['path'] ?? '') });
aparteGlobalConfig.registerToolDisplay('run_command', { quiet: false });
// A command and what it writes, under its line and in the pane; a write, as the change it made.
setupTerminal({ tool: 'run_command' });
// The page does not know what the file held, so the question shows the new content as it is, and no diff.
setupDiff({ tool: 'write_file', preview: false });
aparteGlobalConfig.setTurnSummary({ openWhileRunning: true });

new AparteClient({ streamRunner: createAgentStreamRunner({ endpoint: '/agent' }) }).start();
