/**
 * `<aparte-dictation>` — the microphone of the composer.
 *
 * Placed where the app wants it, like every control of the composer: it is light DOM with no
 * registry, so a control is a tag. It finds its engine by the config it sits in (`setupSpeech`),
 * and the field by the composer around it.
 */
import {
    deferHydrationOf, mountButton, releaseRoles, resolveConfig, showToast, subscribeConfigChange,
    type AparteComposer, type AparteComposerChangeEventDetail, type AparteConfig, type AparteConfigAware,
    type AparteConversationLoadedDetail, type AparteSendEventDetail, type RoleAsk, type RoleHandle,
} from '@aparte/core';
import { micIcon } from '@aparte/core/icons';
import { asSpeechError, type SpeechEngine, type SpeechErrorCode, type SpeechSession } from './engine.js';
import { openInsertion, selectionAt, type Insertion } from './insertion.js';
import { engineOf, onEngineChange, retire, runsHere } from './setup.js';
import { ensureStyles } from './styles.js';
import { word, type WordKey } from './words.js';

/** What the button is doing: also its `data-state`. */
export type DictationState = 'idle' | 'starting' | 'listening' | 'transcribing' | 'failed';

/** One dictation, from the click to its text. */
interface Run {
    engine: SpeechEngine;
    aborter: AbortController;
    session: SpeechSession | null;
    words: Insertion;
    /** The conversation it was started in, as this chat last said it: `null` for a new one, `undefined` when it never said. */
    conversation: string | null | undefined;
    /** That conversation's first message, which tells it apart when its id does not. */
    opening: string | undefined;
    /** The person sent something from here since: a new chat has become a conversation, under an id nobody announced. */
    sent: boolean;
    /** The transcription to ask for again, after one that failed. */
    retry?: () => Promise<string>;
    failures: number;
}

/** Four bars in place of the microphone: a drawing of ours, which the kit puts in its button like any icon. */
const BARS = '<svg class="aparte-icon aparte-dictation-bars" viewBox="0 0 24 24" fill="currentColor" stroke="none">'
    + '<rect x="3" y="2" width="2.5" height="20" rx="1.25"/><rect x="8.5" y="2" width="2.5" height="20" rx="1.25"/>'
    + '<rect x="14" y="2" width="2.5" height="20" rx="1.25"/><rect x="19.5" y="2" width="2.5" height="20" rx="1.25"/></svg>';

/** How many times a failed transcription is offered again: a service that is down must not keep the button. */
const TRIES = 3;

const LABELS: Record<DictationState, WordKey> = {
    idle: 'dictate', starting: 'dictateStop', listening: 'dictateStop', transcribing: 'dictateWorking', failed: 'dictateRetry',
};
const COMPLAINTS: Record<SpeechErrorCode, WordKey> = {
    denied: 'dictationDenied', unavailable: 'dictationUnavailable', 'no-microphone': 'dictationNoMicrophone',
    'no-speech': 'dictationNothing', language: 'dictationLanguage', network: 'dictationNetwork', failed: 'dictationFailed',
};

/**
 * A microphone button: what the person says is written in the composer's field, where they
 * read it over and send it themselves. Nothing is ever sent on its own.
 *
 * It uses the browser's speech recognition until `setupSpeech()` names another engine, and
 * draws nothing where no engine can run. Pressing it again, or typing, ends the dictation;
 * the words stay.
 *
 * @element aparte-dictation
 *
 * @attr {string} speech-lang - The language spoken, as a BCP 47 tag (`fr-FR`). Absent: the
 *   person's own, as their browser says it. Not `lang`, which says what language the button's
 *   label is in.
 * @attr {'idle'|'starting'|'listening'|'transcribing'|'failed'} data-state - Written BY the
 *   element: what it is doing. Read-only.
 * @attr {boolean} data-empty - Written BY the element while it draws no button: no engine runs
 *   here (the browser has none, or the page may not open the microphone). Read-only.
 *
 * @example Just before Send
 * ```html
 * <aparte-composer>
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-dictation></aparte-dictation>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 * ```
 */
export class AparteDictation extends HTMLElement implements AparteConfigAware {
    private _state: DictationState = 'idle';
    private _run: Run | null = null;
    private _composer: AparteComposer | null = null;
    /** Where the kit of the chat draws the button. */
    private _box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;
    private _status: HTMLElement | null = null;
    private _composing = false;
    /** What waits for the end of a composition: the field is the input method's until then. */
    private _held: Array<() => void> = [];
    /** The place after the last dictation, and the draft it is good for: any other, and the place means nothing. */
    private _after: { range: Range; draft: string } | null = null;
    /** The draft, as the composer last said it. */
    private _draft = '';
    /** An `input` event is going through: a draft that changes meanwhile was typed (or dictated), not replaced. */
    private _typing = false;
    private _conversation: string | null | undefined;
    private _offs: Array<() => void> = [];

    /** The language spoken, as a BCP 47 tag; `null` for the person's own. */
    get speechLang(): string | null { return this.getAttribute('speech-lang'); }
    set speechLang(tag: string | null) {
        if (tag) this.setAttribute('speech-lang', tag);
        else this.removeAttribute('speech-lang');
    }

    connectedCallback(): void {
        const composer = this.closest<AparteComposer>('aparte-composer');
        if (!composer) {
            this.setAttribute('data-empty', '');
            console.warn('[aparte] <aparte-dictation> must be placed inside <aparte-composer>: it writes in its field.');
            return;
        }
        ensureStyles(this);
        this._composer = composer;
        const on = (target: EventTarget, type: string, listener: (event: never) => void): void => {
            target.addEventListener(type, listener as EventListener);
            this._offs.push(() => target.removeEventListener(type, listener as EventListener));
        };
        this._draft = composer.value;
        // Seen on its way down, before core reads the field, and on its way up, after.
        const typing = (): void => { this._typing = true; };
        composer.addEventListener('input', typing, true);
        this._offs.push(() => composer.removeEventListener('input', typing, true));
        on(composer, 'input', this._onInput);
        on(composer, 'compositionstart', (event: Event) => { if (this._inField(event)) this._composing = true; });
        on(composer, 'compositionend', this._onComposed);
        on(composer, 'aparte-composer-change', this._onComposerChange);
        on(composer, 'aparte-send', this._onSend);
        // The two ways a transcript becomes another: a conversation opened, and an empty one.
        on(window, 'aparte-conversation-loaded', this._onLoaded);
        on(window, 'aparte-reset-done', this._onEmptied);
        on(window, 'pagehide', () => this._drop());
        on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') this._finish(); });
        this._offs.push(subscribeConfigChange(this, () => this._sync()), onEngineChange(() => this._sync()));
        this._sync();
    }

    disconnectedCallback(): void {
        this._drop();
        for (const off of this._offs) off();
        this._offs = [];
        this._composer = null;
        this._after = null;
        this._composing = this._typing = false;
        this._held = [];
        this._conversation = undefined;
        releaseRoles(this);
    }

    /** See `AparteConfigAware`: a boundary moved, so the engine and the language may be others. */
    aparteConfigChanged(): void { this._sync(); }

    // ── What the person presses ─────────────────────────────────────────

    private readonly _onClick = (): void => {
        if (this._state === 'idle') this._listen();
        else if (this._state === 'starting') this._drop();
        else if (this._state === 'listening') this._finish();
        else if (this._state === 'failed') this._retry();
    };

    private _listen(): void {
        const editor = this._editor();
        if (!editor) return;
        const engine = engineOf(resolveConfig(this));
        const words = openInsertion(editor, this._settle(editor));
        const run: Run = {
            engine, aborter: new AbortController(), session: null, words,
            conversation: this._conversation, opening: this._opening(), sent: false, failures: 0,
        };
        this._run = run;
        this._become('starting');
        const current = (): boolean => this._run === run && !run.aborter.signal.aborted;
        // In the click itself: a browser gives the microphone to a gesture. Inside a promise, for an engine
        // that throws where it should have rejected.
        new Promise<SpeechSession>((begun) => begun(engine.start({
            lang: this._language(),
            signal: run.aborter.signal,
            onText: (text, settled) => {
                // While a word is being composed the field is not touched: the next text holds this one.
                if (current() && !this._composing) run.words.write(text, settled);
            },
            onLevel: (level) => { if (current()) this._loud(level); },
            onClosed: () => { if (current() && this._state === 'listening') this._become('transcribing'); },
        }))).then((session) => {
            if (!current()) return;
            run.session = session;
            this._become('listening');
            this._await(run, session.ended);
        }, (error: unknown) => { if (current()) this._fail(run, error); });
    }

    /** The place to go on from, if the field has not the caret. A word left half composed is finished first. */
    private _settle(editor: HTMLElement): Range | null {
        if (this._composing) {
            // An Android keyboard composes every word until a space, and the field would stay its own.
            const selection = selectionAt(editor);
            const caret = selection?.rangeCount && editor.contains(selection.focusNode) ? selection.getRangeAt(0).cloneRange() : null;
            caret?.collapse(false);
            editor.blur();
            this._onComposed();
            if (caret) return caret;
        }
        return this._after && this._after.draft === this._composer?.value ? this._after.range : null;
    }

    private _await(run: Run, text: Promise<string>): void {
        text.then(
            (said) => { if (this._run === run) this._whenComposed(() => { if (this._run === run) this._land(run, said); }); },
            (error: unknown) => { if (this._run === run) this._fail(run, error); },
        );
    }

    /** The text is whole: put it in the field, and be ready for the next one. */
    private _land(run: Run, said: string): void {
        run.words.write(said, said.length);
        this._leave(run);
        if (said.trim()) this._announce('dictateDone');
    }

    private _retry(): void {
        const run = this._run;
        if (!run?.retry) return;
        this._become('transcribing');
        this._await(run, run.retry());
    }

    private _fail(run: Run, error: unknown): void {
        const { code, retry, microphone } = asSpeechError(error);
        if (retry && ++run.failures <= TRIES) {
            run.retry = retry;
            this._become('failed');
            this._say('dictationKept');
            return;
        }
        if (code === 'failed') console.warn('[aparte] dictation failed:', error);
        this._leave(run);
        if (code === 'no-speech' && microphone) this._say('dictationNothingBy', { microphone });
        else this._say(COMPLAINTS[code]);
        if (code === 'unavailable') retire(run.engine);
    }

    /** Close the microphone; the text still comes. */
    private _finish(): void {
        const run = this._run;
        if (this._state === 'starting') this._drop();
        if (this._state !== 'listening' || !run?.session) return;
        this._become('transcribing');
        run.session.finish();
    }

    /** Give the dictation up. The words already in the field stay. */
    private _drop(): void {
        const run = this._run;
        if (!run) return;
        run.aborter.abort();
        this._leave(run);
    }

    private _leave(run: Run): void {
        this._run = null;
        this._become('idle');
        this._whenComposed(() => {
            const range = run.words.close();
            if (range) this._after = { range, draft: this._composer?.value ?? '' };
        });
    }

    // ── What happens around it ──────────────────────────────────────────

    private _editor(): HTMLElement | null {
        return this._composer?.querySelector<HTMLElement>('aparte-composer-input .aparte-ci-editor') ?? null;
    }

    /** From the field itself, and not from another control of the composer (a search among the models). */
    private _inField(event: Event): boolean {
        return this._editor()?.contains(event.target as Node) ?? false;
    }

    private readonly _onInput = (event: Event): void => {
        this._typing = false;
        const run = this._run;
        if (!run || run.words.writing || !this._inField(event)) return;
        // The person writes in the field: words on screen are theirs now, and a late one must not
        // rewrite them. With none on screen yet, the text still comes, where it was started.
        if (run.words.placed) this._drop();
        else this._finish();
    };

    private readonly _onComposed = (): void => {
        this._composing = false;
        for (const act of this._held.splice(0)) act();
    };

    private _whenComposed(act: () => void): void {
        if (this._composing) this._held.push(act);
        else act();
    }

    private readonly _onComposerChange = (event: CustomEvent<AparteComposerChangeEventDetail>): void => {
        const { value, disabled, panelActive } = event.detail.state;
        const replaced = value !== this._draft && !this._typing;
        this._draft = value;
        if (this._button && disabled !== this._disabled) this._draw();
        // The draft went from under the words: queued, sent, or replaced by the app.
        if (this._run && !this._run.words.alive) {
            this._drop();
            return;
        }
        if (replaced) this._run?.words.renew();
        if (disabled || panelActive) this._finish();
    };

    private readonly _onSend = (event: CustomEvent<AparteSendEventDetail>): void => {
        const run = this._run;
        // Nothing of ours in the message: it is not read, which core takes for an answer.
        if (!run) return;
        const { content } = event.detail;
        // A message that waited in the queue goes by here too; the draft is still being written.
        if (!content || content !== this._composer?.value.trim()) return;
        run.sent = true;
        setTimeout(() => { run.opening = this._opening(); });
        // Words on screen went with the message. A recording, or one kept for another try, has not.
        if (run.words.placed) this._drop();
        else this._finish();
    };

    private readonly _onLoaded = (event: CustomEvent<AparteConversationLoadedDetail>): void => {
        if (!this._mine(event)) return;
        const { conversationId } = event.detail;
        this._conversation = conversationId;
        const run = this._run;
        if (!run) return;
        // By its id, when this chat has said it. A chat that was new, or never said, is told by its messages.
        const known = run.conversation !== undefined && !run.sent;
        if (known ? conversationId !== run.conversation : this._opening() !== run.opening) this._drop();
    };

    private readonly _onEmptied = (event: Event): void => {
        if (!this._mine(event)) return;
        const run = this._run;
        // A list handed again empties the transcript and fills it at once: read it after.
        setTimeout(() => {
            const opening = this._opening();
            if (opening === undefined) this._conversation = null;
            if (run && this._run === run && opening !== run.opening) this._drop();
        });
    };

    /** The chat around the composer, or the one a composer placed elsewhere in the page names. */
    private _chat(): HTMLElement | null {
        const around = this._composer?.closest<HTMLElement>('aparte-chat, [data-aparte-chat]');
        const named = this._composer?.getAttribute('target');
        return around ?? (named ? (this.getRootNode() as Document | ShadowRoot).getElementById(named) : null);
    }

    /** What another chat of the page does is not this one's business. */
    private _mine(event: Event): boolean {
        const chat = this._chat();
        return !chat || event.composedPath().includes(chat);
    }

    private _opening(): string | undefined {
        const transcript = this._chat()?.querySelector<HTMLElement & { getMessages?(): Array<{ id: string }> }>('aparte-chat-viewport');
        return transcript?.getMessages?.()[0]?.id;
    }

    /**
     * The language spoken: the app's word, else the person's own browser, else the chat's. The
     * page's comes last on purpose: a French speaker in an English app speaks French.
     */
    private _language(): string {
        const named = this.speechLang;
        if (named) return named;
        const own = navigator.language || resolveConfig(this).getLocale().tag || '';
        // An engine knows `fr-FR` better than `fr`.
        return own.includes('-') ? own : navigator.languages?.find((tag) => tag.startsWith(`${own}-`)) ?? own;
    }

    // ── What is drawn ───────────────────────────────────────────────────

    private _sync(): void {
        if (!this._composer) return;
        const offered = runsHere(engineOf(resolveConfig(this)));
        this.toggleAttribute('data-empty', !offered && !this._run);
        if (!offered && !this._run) {
            const focused = this._box?.contains((this.getRootNode() as Document | ShadowRoot).activeElement) === true;
            this._button?.destroy();
            this.replaceChildren();
            // The keyboard was on the button: it goes to the field, not to the top of the page.
            if (focused) this._composer.focus();
            this._button = this._box = this._status = null;
            this.setAttribute('data-state', this._state);
            return;
        }
        if (!this._button) {
            this._box = document.createElement('span');
            this._box.className = 'aparte-dictation-button';
            // The field keeps the caret, and a phone its keyboard as it was.
            this._box.addEventListener('mousedown', (event) => event.preventDefault());
            this._status = document.createElement('span');
            this._status.className = 'aparte-sr-only';
            this._status.setAttribute('role', 'status');
            this.replaceChildren(this._box, this._status);
        }
        this._draw();
    }

    private _become(state: DictationState): void {
        this._state = state;
        // Not that it listens: a screen reader would speak into the microphone.
        if (state === 'transcribing') this._announce('dictateWorking');
        else this._status?.replaceChildren();
        this._sync();
    }

    private _disabled = false;
    private _draw(): void {
        const config = resolveConfig(this);
        const state = this._state;
        this.setAttribute('data-state', state);
        if (state !== 'listening') {
            this.removeAttribute('data-level');
            this.style.removeProperty('--_level');
        }
        const failed = state === 'failed';
        const busy = !failed && state !== 'idle';
        // On our box, since the button in it is the kit's; not on the element, where a screen reader would hold back the status line.
        this._box!.setAttribute('aria-busy', String(state === 'starting' || state === 'transcribing'));
        this._disabled = this._composer?.disabled ?? false;
        const ask: RoleAsk<HTMLElement>['button'] = {
            label: word(config, LABELS[state]), icon: this._icon(config), iconOnly: true, size: 'md', disabled: this._disabled,
            emphasis: busy ? 'soft' : 'quiet', tone: failed ? 'danger' : busy ? 'primary' : 'neutral', onAct: this._onClick,
        };
        if (this._button) this._button.update(ask);
        else this._button = mountButton(this._box!, ask, { owner: this });
    }

    private _icon(config: AparteConfig): string {
        if (this._state === 'listening') return BARS;
        if (this._state === 'failed') return 'retry';
        if (this._state === 'starting' || this._state === 'transcribing') return 'loading';
        return config.getIcon('mic') ?? micIcon;
    }

    /** Said on the element, which the bars read it from: the kit is not asked again for each measure. */
    private _loud(level: number): void {
        if (this._state !== 'listening') return;
        this.setAttribute('data-level', '');
        this.style.setProperty('--_level', level.toFixed(2));
    }

    private _announce(key: WordKey): void {
        this._status?.replaceChildren(word(resolveConfig(this), key));
    }

    private _say(key: WordKey, { microphone = '' } = {}): void {
        // A function, so a `$` in a device's name stays one.
        const said = word(resolveConfig(this), key).replace('{microphone}', () => microphone);
        showToast(said, { tone: 'warning', target: this._chat() ?? this });
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-dictation')) {
    // Before defining, like core's own elements: in a server-rendered chat the tag waits
    // for the wrapper's release instead of drawing into the DOM the framework hydrates.
    deferHydrationOf(AparteDictation);
    customElements.define('aparte-dictation', AparteDictation);
}
