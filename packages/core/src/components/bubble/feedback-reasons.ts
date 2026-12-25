import { mountButton, type RoleAsk, type RoleHandle } from '../../roles/index.js';

/**
 * The row a thumbs-down opens, when the app listed reasons (`setBubbleActions({ feedbackReasons })`):
 * one press says why, and the row goes. Not saying is a press too.
 *
 * `row` is empty, and in the page. What comes back writes its words, now and in another language.
 */
export function askFeedbackReasons(row: HTMLElement, reasons: readonly string[], onAnswer: (reason: string | null) => void): (title: string, dismiss: string) => void {
    row.className = 'aparte-feedback-reasons';
    row.setAttribute('role', 'group');
    const said = document.createElement('span');
    row.append(said);
    const drawn: RoleHandle<'button'>[] = [];
    return (title, dismiss) => {
        row.setAttribute('aria-label', title);
        said.textContent = title;
        const asks: RoleAsk<HTMLElement>['button'][] = [
            ...reasons.map((label) => ({ label, onAct: () => onAnswer(label) })),
            { label: dismiss, emphasis: 'quiet', onAct: () => onAnswer(null) },
        ];
        asks.forEach((ask, i) => {
            if (drawn[i]) { drawn[i].update({ size: 'sm', ...ask }); return; }
            const box = document.createElement('span');
            row.append(box);
            drawn.push(mountButton(box, { size: 'sm', ...ask }, { owner: row }));
        });
    };
}
