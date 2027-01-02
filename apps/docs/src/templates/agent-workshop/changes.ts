/**
 * Changes: the diff of every file the agent edited, and the one it asks to make, answered here as well
 * as in the chat. A comment waits on its line until the review is sent, all of it at once; a change is
 * taken back where it is drawn, and the page and the tests follow.
 */
import type { AparteViewType } from '@aparte/core';
import { diffTexts, revertHunk, type AparteDiff, type AparteDiffComment } from '@aparte/plugin-diff';
import '@aparte/plugin-diff';
import { el } from './dom';
import type { Project } from './project';

/** How a review message starts: the scripted agent knows one by it (scenario.ts). */
export const REVIEW_HEADING = 'Review of your changes';

/** `+1 −1`: the lines of every change, or nothing. */
export function hintOf(project: Project): string | undefined {
    let [added, removed] = [0, 0];
    for (const { path, before, after } of project.changes()) {
        for (const { kind } of diffTexts(before, after, { path }).hunks.flatMap((hunk) => hunk.lines)) {
            if (kind === 'add') added++;
            else if (kind === 'del') removed++;
        }
    }
    return added + removed > 0 ? `+${added} −${removed}` : undefined;
}

export function changesKind(project: Project, sendReview: (text: string) => boolean): AparteViewType {
    return {
        id: 'changes', label: 'Changes', icon: 'edit', keys: 'Ctrl+Shift+D', unique: true,
        follows: ['write_file'],
        opens: { write_file: (call) => (call.status === 'resolved' || call.status === 'awaiting-approval' ? {} : null) },
        mount(host) {
            const none = el('div', 'aparte-empty agent-workshop__empty');
            const icon = document.createElement('aparte-icon');
            icon.setAttribute('name', 'edit');
            none.append(icon, el('p', 'aparte-empty__title', 'No changes yet'), el('p', 'aparte-empty__text', 'What the agent edits shows here as a diff.'));
            const root = el('div', 'agent-workshop__changes');
            // What is left when a button goes with what it did: the focus waits there.
            root.tabIndex = -1;

            const button = (label: string, look: string, act: () => void): HTMLButtonElement => {
                const made = el('button', `aparte-btn aparte-btn--sm ${look}`, label);
                made.type = 'button';
                made.addEventListener('click', act);
                return made;
            };
            const bar = (...parts: HTMLElement[]): HTMLElement => {
                const made = el('div', 'agent-workshop__review');
                made.append(...parts);
                return made;
            };

            // The change the agent asks to make, with the same two answers as above the message box.
            const asked = el('section', 'agent-workshop__asked');
            asked.setAttribute('aria-label', 'A change that waits for your yes');
            const proposed: AparteDiff = document.createElement('aparte-diff');
            const answer = (yes: boolean) => (): void => {
                root.focus({ preventScroll: true });
                project.proposal?.answer(yes);
            };
            asked.append(
                bar(el('span', '', 'The agent asks to make this change.'), button('Reject', 'aparte-btn--ghost', answer(false)), button('Allow', 'aparte-btn--primary aparte-btn--solid', answer(true))),
                proposed,
            );

            const note = el('span');
            note.setAttribute('aria-live', 'polite');
            const comments: ReviewComment[] = [];
            const waiting = (): ReviewComment[] => comments.filter((comment) => comment.state === 'pending');
            const send = button('Send review', 'aparte-btn--primary aparte-btn--solid', () => {
                const pending = waiting();
                if (!pending.length || !sendReview(reviewMessage(pending))) return;
                for (const comment of pending) comment.state = 'sent';
                diff.comments = comments;
                drawReview();
            });
            const review = bar(note, send);
            const diff: AparteDiff = document.createElement('aparte-diff');
            diff.commentable = true;
            diff.hunkActions = [{ id: 'revert', label: 'Revert' }];
            root.append(none, asked, review, diff);
            host.append(root);

            const drawReview = (): void => {
                const count = waiting().length;
                send.disabled = count === 0;
                note.textContent = count === 0 ? 'Pick a line to comment on it.' : `${count} comment${count === 1 ? '' : 's'} to send.`;
            };
            const draw = (): void => {
                const changes = project.changes();
                const { proposal } = project;
                none.hidden = changes.length > 0 || proposal !== null;
                asked.hidden = proposal === null;
                if (proposal) proposed.diff = { path: proposal.path, before: proposal.before, after: proposal.after };
                review.hidden = diff.hidden = changes.length === 0;
                diff.diff = changes;
                drawReview();
            };
            diff.addEventListener('aparte-diff-comment', (event) => {
                comments.push({ ...event.detail, id: `c${comments.length + 1}`, state: 'pending' });
                diff.comments = comments;
                drawReview();
            });
            // The lines it drew are put back, and nothing else of the file.
            diff.addEventListener('aparte-diff-hunk-action', ({ detail }) => {
                const back = revertHunk(project.files.get(detail.path) ?? '', detail.hunk);
                if (back === null) return;
                root.focus({ preventScroll: true });
                project.write(detail.path, back);
            });
            const unwatch = project.watch((what) => { if (what === 'files') draw(); });
            draw();
            return { update() {}, destroy: unwatch };
        },
    };
}

/** A comment on the diff, with the lines it is about (the event's `code`), as the review quotes it. */
export type ReviewComment = AparteDiffComment & { code: string };

/**
 * The comments as ONE message to the agent, one line each: where it is, the first line it is
 * about, and what the reader said. The agent reads the whole review at once, as a reviewer
 * sends one.
 */
export function reviewMessage(comments: readonly ReviewComment[]): string {
    const lines = comments.map((comment) => {
        const where = comment.startLine === comment.endLine ? `line ${comment.startLine}` : `lines ${comment.startLine}–${comment.endLine}`;
        const first = comment.code.split('\n')[0]!.trim();
        const more = comment.code.includes('\n') ? ' …' : '';
        const quote = first ? `, \`${first.replace(/`/g, "'")}\`${more}` : '';
        return `- ${comment.path}, ${comment.side === 'old' ? 'removed ' : ''}${where}${quote} — ${comment.text.replace(/\s+/g, ' ')}`;
    });
    return `${REVIEW_HEADING}, ${comments.length} comment${comments.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}`;
}
