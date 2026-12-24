import { resolveConfig } from '../../config/index.js';
import type { AparteComposer, AparteComposerPanelMode } from './aparte-composer.js';
import { mountButton, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { holdPointer } from '../../elicitation/hold-pointer.js';

/**
 * Submit button primitive for `<aparte-composer>`.
 *
 * One control, three meanings: **send**, **stop** while the root is streaming, and — when
 * an elicitation panel is open — **submit** the answer; a panel whose mode is `'none'`
 * (its options settle on the click) takes the button out of the layout entirely. The
 * panel outranks streaming: while one is open the button stays the answer control and a
 * streaming change is ignored. The icon moves with the meaning (paper plane, square,
 * check), because a paper plane that means "answer" is a lie. All three are decided by the root's state
 * — its `value`, `attachments`, `disabled`, `streaming` and the panel payload it
 * broadcasts — not by anything this element owns, which is why it recomputes its chrome
 * rather than re-rendering: a rebuild would put a paper plane back mid-stream, drop out
 * of answer mode, and take the focus off the control most likely to be holding it.
 *
 * "Empty" counts attachments: a pending attachment with no text still enables the
 * button, because that is a message the composer can send.
 *
 * It owns its subtree — the button is generated on connect and children placed inside
 * are replaced, so there is nothing to project. The host element itself is
 * `display: contents`, so it adds no box: the layout comes from whatever flex row you put
 * it in, and the CSS variables below style the inner button.
 *
 * It needs an `<aparte-composer>` ancestor: without one the button renders disabled, no
 * root event ever reaches it, and a click has nothing to submit to.
 *
 * It is not the place to gate on model selection: the opt-in
 * `aparteGlobalConfig.setRequireModelSelection()` gate already blocks this element's
 * pointer events through `aparte-composer[data-model-gated]`.
 *
 * @element aparte-composer-send
 *
 * @attr {string} data-act - Reflected BY the element, from the button inside it: what a press does
 *   now. `send` at rest, `stop` while a reply streams, `submit` while a panel asks a question. A test
 *   reads it here and presses the `button` inside: `aparte-composer-send[data-act="stop"] button`.
 *   Read-only.
 *
 * @cssprop [--aparte-composer-control-size=var(--aparte-btn-size-lg)] - Width/height of the button inside the
 *          `.aparte-composer-row` layout helper, shared with the input's single-line
 *          height so the row stays aligned. It wins over `--aparte-send-btn-size` there.
 * @cssprop [--aparte-send-btn-size=var(--aparte-btn-size-lg)] - Width/height of the button outside that row
 *          helper. On coarse pointers it is raised to `--aparte-touch-target-size`.
 * @cssprop [--aparte-touch-target-size=44px] - Hit-area floor applied to the button
 *          under `@media (pointer: coarse)`.
 * @cssprop [--aparte-radius-send-btn=var(--aparte-radius-md)] - Corner radius of the button.
 * @cssprop --aparte-primary - Button background.
 * @cssprop --aparte-primary-hover - Button background on hover, while enabled.
 * @cssprop --aparte-on-primary - The glyph's colour. Undeclared by default, which means
 *          the recipe derives it from `--aparte-primary` itself, so a theme that changes
 *          the fill gets a readable glyph with no second edit. Declare it to choose one
 *          — it then applies to every primary control, which is the honest scope.
 * @cssprop [--aparte-ink-flip=0.58] - Fill lightness at which the derived ink flips from
 *          dark to light, for every solid control.
 * @cssprop [--aparte-ink-dark=0.176] - How dark that derived ink goes. Not 0: at zero
 *          lightness OKLCH drops the chroma, and the ink loses the fill's own hue.
 * @cssprop --aparte-send-disabled-bg - Background while disabled (falls back to
 *          `--aparte-primary`, which is then dimmed by opacity).
  *
 * @example
 * <!-- One button for both halves of the turn: it submits, and while a reply streams it
 *      becomes the stop button. -->
 * <aparte-composer>
 *   <div class="aparte-composer-row">
 *     <aparte-composer-input></aparte-composer-input>
 *     <aparte-composer-send></aparte-composer-send>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerSend extends HTMLElement {
    private _box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;
    private _unsubscribes: (() => void)[] = [];
    /**
     * The last `panel-change` payload: this button has three meanings, and two of them are
     * decided by state it does not own, the root's `streaming` and this.
     */
    private _panel: { active: boolean; submitEnabled: boolean; mode: AparteComposerPanelMode } | null = null;

    /**
     * What the button showed when it was pressed: a click does that, not what the button became
     * meanwhile. A reply ending between the press and the release turned Stop back into Send, and
     * the click sent the draft the person had written for later. Read only for a click a press
     * produced (`detail` 1 or more): a press that never became a click (the pointer slid off, a
     * touch turned into a scroll) left its record behind, and the keyboard's next activation was
     * read as that press. Heard on this element, whoever drew the button.
     *
     * The clicks of one series, a double click and more, all mean what the first one did: the
     * button turns from Send to Stop and back under them, and the second half of a pair sent the
     * draft, or cut the reply it had just asked for. A series begun elsewhere, on an answer that left
     * this button in its place, means nothing here.
     */
    private _pressedAct: string | null = null;
    private _meant: string | null = null;
    /** Which click of its series this one is; 0 for the keyboard, and once the click is over. */
    private _click = 0;
    private _clickedAt = 0;
    private _onPress = (): void => { this._pressedAct = this.getAttribute('data-act'); };
    private _onClick = (e: MouseEvent): void => {
        this._click = e.detail;
        if (e.detail < 2) { this._meant = this._pressedAct; this._pressedAct = null; }
        // No system waits a second for the next click of a series: this one did not begin here.
        else if (e.timeStamp - this._clickedAt > 1000) this._meant = '';
        this._clickedAt = e.timeStamp;
        setTimeout(() => { this._click = 0; }, 0);
    };

    connectedCallback(): void {
        if (!this._box) {
            this._box = document.createElement('span');
            this._box.className = 'aparte-send-box';
            this.replaceChildren(this._box);
        }
        this.addEventListener('click', this._onClick, true);
        this.addEventListener('pointerdown', this._onPress, true);
        this._sync();
        this._connectToRoot();
    }

    disconnectedCallback(): void {
        this.removeEventListener('click', this._onClick, true);
        this.removeEventListener('pointerdown', this._onPress, true);
        this._unsubscribes.forEach(fn => fn());
        this._unsubscribes = [];
        releaseRoles(this);
    }

    // ── Private ─────────────────────────────────────────────────────────────

    private _getRoot(): AparteComposer | null {
        return this.closest('aparte-composer') as AparteComposer | null;
    }

    private _connectToRoot(): void {
        const root = this._getRoot();
        if (!root) return;
        const sync = (): void => this._sync();
        this._unsubscribes.push(
            root._on('value-change', sync),
            root._on('disabled-change', sync),
            root._on('streaming-change', sync),
            root._on('attachments-change', sync),
            root._on('stop-label-change', sync),
            root._on('panel-change', (payload) => {
                // A question has just opened, and this button is its answer: held as the panel is,
                // under a pointer that was on Stop, or on Submit for the question before.
                if (payload.active && !this._panel?.active) holdPointer(this._box!);
                this._panel = payload;
                this._sync();
            }),
            // A new icon set, another language.
            subscribeConfigChange(this, sync),
        );
    }

    /**
     * What a press does now, and how the button says it. The panel outranks streaming: while a
     * question is open the button is its answer. The icon moves with the meaning: a paper plane
     * would read as "send a message" while the label says "Submit".
     *
     * A panel whose options settle themselves (`mode: 'none'`) has no act for this button: the
     * composer's `[data-panel-mode="none"]` rule takes it out of the layout, and it is not
     * relabelled, only disabled.
     */
    private _sync(): void {
        const root = this._getRoot();
        const config = resolveConfig(this);
        const panel = this._panel?.active ? this._panel : null;
        const quiet = panel?.mode === 'none';
        const act = quiet ? (this.getAttribute('data-act') as 'send' | 'stop' | 'submit' | null) ?? 'send' : panel ? 'submit' : root?.streaming ? 'stop' : 'send';
        const [label, icon, disabled] = {
            submit: [config.t('submitButton') || 'Submit', 'check', !panel?.submitEnabled] as const,
            // The composer's `stopLabel` first: the app named what this stop interrupts.
            stop: [root?.stopLabel || config.t('stopButton') || 'Stop', 'stop', false] as const,
            send: [config.t('sendButton') || 'Send', 'send', !root || root.disabled || (root.value.trim() === '' && root.attachments.length === 0)] as const,
        }[act];
        // Before the ask: the stylesheet and our own kit read the act from here.
        this.setAttribute('data-act', act);
        const ask = { label, icon, iconOnly: true, tone: 'primary', emphasis: 'solid', size: 'lg', disabled: quiet || disabled, onAct: this._onAct } as const;
        if (this._button) this._button.update(ask);
        else this._button = mountButton(this._box!, ask, { owner: this });
    }

    private _onAct = (): void => {
        const act = this.getAttribute('data-act');
        // Not what the person pressed: a reply ended under the press, or this is the rest of a
        // double click. A third press on what is now Stop is somebody who wants it to stop.
        if (this._click && this._meant !== null && this._meant !== act && !(act === 'stop' && this._click > 2)) return;
        this._getRoot()?.submit();
    };
}

/** Define `<aparte-composer-send>`, unless another copy of core already has. */
export function defineComposerSend(): void {
    deferHydrationOf(AparteComposerSend);
    if (!customElements.get('aparte-composer-send')) customElements.define('aparte-composer-send', AparteComposerSend);
}
