/**
 * Elicitation — the generic "pause the run and ask the user for typed input"
 * primitive. Generalises the bespoke `ask_user` tool: the KIND of question
 * is carried by a flat schema, not by a dedicated tool. Shape is aligned with
 * MCP elicitation (message + requested schema, accept/decline), but the
 * mechanism is transport-agnostic and framework-agnostic — a typed presenter
 * registered per config instance, never window events.
 */

/** A single choice field: radios (default) or checkboxes (`multiple`). */
export interface AparteElicitationEnumField {
    type: 'enum';
    title?: string;
    /**
     * A SHORT label for this question — two or three words, no sentence.
     *
     * A multi-question form is presented one question at a time, with a chip per
     * question, and a chip cannot hold a sentence. `title` is the question as the
     * user reads it; `header` is how it is referred to. Omitted, the chip falls back
     * to the question's position, which is honest and never truncates badly.
     */
    header?: string;
    description?: string;
    options: Array<{ value: string; label?: string; description?: string; recommended?: boolean }>;
    /** Checkboxes (multi-select) instead of radios. */
    multiple?: boolean;
    /** Offer a free-text "Other…" fallback. Default true. */
    allowOther?: boolean;
    /** Pre-selected value (or values, when `multiple`). */
    default?: string | string[];
}

/** A yes/no field, rendered as two choices. */
export interface AparteElicitationBooleanField {
    type: 'boolean';
    title?: string;
    /**
     * A SHORT label for this question — two or three words, no sentence.
     *
     * A multi-question form is presented one question at a time, with a chip per
     * question, and a chip cannot hold a sentence. `title` is the question as the
     * user reads it; `header` is how it is referred to. Omitted, the chip falls back
     * to the question's position, which is honest and never truncates badly.
     */
    header?: string;
    description?: string;
    default?: boolean;
    /** Labels for the two choices (fall back to the locale yes/no). */
    trueLabel?: string;
    falseLabel?: string;
}

/** A free-text field. */
export interface AparteElicitationStringField {
    type: 'string';
    title?: string;
    /**
     * A SHORT label for this question — two or three words, no sentence.
     *
     * A multi-question form is presented one question at a time, with a chip per
     * question, and a chip cannot hold a sentence. `title` is the question as the
     * user reads it; `header` is how it is referred to. Omitted, the chip falls back
     * to the question's position, which is honest and never truncates badly.
     */
    header?: string;
    description?: string;
    placeholder?: string;
    default?: string;
    /** Render a multi-line textarea. */
    multiline?: boolean;
    /** Required to accept. Default true. */
    required?: boolean;
    minLength?: number;
    maxLength?: number;
}

/** A single input field. */
export type AparteElicitationField =
    | AparteElicitationEnumField
    | AparteElicitationBooleanField
    | AparteElicitationStringField;

/** A multi-field form: one labelled field per property. */
export interface AparteElicitationObjectSchema {
    type: 'object';
    properties: Record<string, AparteElicitationField>;
    /** Which keys must be filled to accept. Default: all of them. */
    required?: string[];
}

/** The schema for a request: a single field, or an object (form) of fields. */
export type AparteElicitationSchema = AparteElicitationField | AparteElicitationObjectSchema;

export interface AparteElicitationRequest {
    /** Human-readable prompt shown above the input(s). */
    /**
     * The sentence above everything else. A string, or a function re-read on relabel.
     *
     * Same reason as an option's `label`: the question has to follow a language switch
     * too, or a panel asks "Run delete_file?" over buttons in another language. A
     * resolved string has nothing to re-derive from.
     *
     * A function only makes sense when the text comes from the LOCALE, which is core's
     * own approval question. A tool's question is model-authored: it is a string, and
     * re-reading it would mean nothing.
     */
    message: string | (() => string);
    /**
     * The body under the question: what is actually being decided.
     *
     * TEXT, and shown as text — a preformatted block the panel renders through
     * `textContent`. It carries what a person is being asked to approve (for a tool,
     * the arguments the model chose), so the decision surface shows what is being
     * decided and not only the tool's name.
     *
     * Not markup, and not a render hook: the content here is model-authored, so the
     * string arm of a hook would be a model-to-DOM XSS on the highest-stakes control
     * in the library. A host that wants a diff view registers its own presenter.
     *
     * Ignored on `kind: 'question'` — a question's body is its schema.
     */
    details?: string;
    /**
     * What the call would do, drawn — mounted between the question and the options of an
     * approval. An element is mounted as it is; a string goes through the config's HTML
     * sanitizer. For a tool it is what its display's `approvalPreview` returns. Ignored on
     * `kind: 'question'`.
     */
    preview?: HTMLElement | string;
    /** What to ask for. */
    /**
     * What value to collect. Required on a `'question'`, absent on an `'approval'` —
     * a decision is not a value, and a schema there would be a form with nothing in it.
     */
    schema?: AparteElicitationSchema;
    /**
     * An element inside the target chat, used to resolve WHICH instance presents
     * the request (its config + composer). Omit for the global/default chat.
     */
    target?: HTMLElement | null;
    /**
     * What kind of request this is, which decides what the panel puts on screen.
     *
     * `'question'` (the default) collects a VALUE against `schema`. `'approval'` asks
     * the user to pick one of `options` — a decision, not a value — and its answer is
     * an {@link AparteApprovalAnswer}. One mechanism, two presentations: what a person
     * is being asked for differs, where they answer does not.
     */
    kind?: 'question' | 'approval';
    /**
     * The options offered, on `kind: 'approval'`. Required there, ignored otherwise.
     *
     * Supplied per request, never fixed by core: a gate that has nowhere to remember a
     * grant offers two, one that does offers three. Rendering an option the host cannot
     * honour is the affordance rule read backwards.
     */
    options?: readonly AparteApprovalOption[];
    /**
     * On `kind: 'approval'`, whether the person may answer in words instead of an option —
     * the "or tell it what to do instead" field, whose text comes back as the answer's
     * `instruction`. `false` leaves the options alone, for a decision that has to be one of
     * them. The same name, and the same meaning, as a question's `allowOther`. The corner
     * still declines: an unanswered approval is never a yes.
     * @default true
     */
    allowOther?: boolean;
    /**
     * The conversation the request belongs to: the one open in the chat when the person
     * acted, which a presenter of the app's own files the request under. Core's approval
     * question carries it, and so does a tool handler that passes its context's
     * `conversationId`. Absent when the chat has none.
     */
    conversationId?: string;
    /** The reply the request belongs to, when a turn asks it — core's approval question carries it. */
    messageId?: string;
    /**
     * Aborts the request — the panel closes and the promise REJECTS with
     * {@link AparteElicitationAbortError}. Pass a tool handler's signal so a
     * client-side timeout or a stopped turn tears the panel down instead of leaving
     * it open.
     */
    signal?: AbortSignal;
}

/**
 * One thing the user can pick on an approval.
 *
 * The requester writes the LABEL, always. Core cannot know that "and always for git
 * commands" is meaningful, or that this workspace has somewhere to remember it — so an
 * option offering a scope exists only because the host built it and can honour it.
 * Two options may share a `value` and differ only in scope,
 * which is what "Yes" and "Yes, and always for X" are: the same verdict, a different
 * reach.
 */
export interface AparteApprovalOption {
    /** What {@link AparteApprovalAnswer.option} reports when this one is chosen. */
    value: string;
    /**
     * What the user reads. A string, or a function re-read on every relabel.
     *
     * The function arm exists because these are the highest-stakes strings in the
     * library and they have to follow a language switch WHILE the request is open — a
     * person deciding whether to let a tool run should not be reading the choice in a
     * language they did not pick. A plain string cannot: the panel receives it already
     * resolved and has nothing to re-derive it from.
     *
     * So core's own two options pass a function that reads the locale, and a host
     * passes whatever it likes: its label is its string, and core has no business
     * translating it.
     */
    label: string | (() => string);
    /**
     * What choosing it commits to, drawn under the label — the scope of an "always".
     *
     * A label can say "Always allow" and not what that reaches: a host that remembers
     * only the first word of a command (`git`, for `git status`) would have the user
     * authorise every git command believing they had authorised one. Two options that
     * differ only in reach differ on screen: `description: 'git status'` beside
     * `description: 'git *'`.
     *
     * Same two arms as `label`, for the same reason: it follows a language switch
     * while the request is open.
     */
    description?: string | (() => string);
    /**
     * How it is drawn. `'affirm'` and `'deny'` are the two poles a decision has; a
     * third would be a preference, not a meaning, so there is no `'neutral'`.
     */
    tone?: 'affirm' | 'deny';
}

/**
 * What an approval resolves with, as `content`.
 *
 * `instruction` is the free-text arm — "no, do this instead" — and it is a separate
 * field rather than a magic `option` value because only the host can name its options,
 * and this text is the user's. It reaches the model as the refusal's reason, which is
 * possible because a refusal hands the model a turn to read it in.
 */
export interface AparteApprovalAnswer {
    /** The `value` of the option chosen, or `undefined` when only text was given. */
    option?: string;
    /** What the user typed instead, if they typed anything. */
    instruction?: string;
}

/**
 * The user's response. `content` matches the schema:
 * enum→string, enum+multiple→string[], boolean→boolean, string→string,
 * object→Record<key, value>.
 */
export type AparteElicitationResult =
    | { action: 'accept'; content: unknown }
    | { action: 'decline' };

/**
 * A question or an approval a chat is asking, as `observeElicitations` hands it to the app.
 *
 * `respond()` answers it from wherever the app shows it, with what the chat's panel would have
 * resolved: for a question, `{ action: 'accept', content }` where `content` is the value its
 * `schema` collects (an `enum` field's option `value`, a `string[]` when it allows several, the
 * text of a free answer, an object of those keyed by field for a form), or `{ action: 'decline' }`;
 * for an approval, `{ action: 'accept', content: { option } }` with the `value` of one of its
 * `options` (an {@link AparteApprovalAnswer}, which may carry an `instruction` instead).
 */
export interface AparteElicitationPending {
    /** The request as the chat asked it: its message, schema or options, its conversation. */
    readonly request: AparteElicitationRequest;
    /** Answer it in the chat's place. Ignored once it is settled. */
    respond(result: AparteElicitationResult): void;
    /** Resolves when it no longer waits: answered here or in the chat, or ended without an answer. */
    readonly settled: Promise<void>;
}

/**
 * The request ended without an answer: the turn was stopped, the signal fired, the
 * question was taken away by another request, or nothing was mounted to ask it.
 *
 * A THROW, and not a third member of {@link AparteElicitationResult}. A value is easy
 * to handle as though it were an answer: a cancelled request read as a refusal would
 * tell the model "Tool execution was rejected by the user." when the user had pressed
 * Stop. A rejection cannot be mistaken for a decision by a caller that forgot a branch.
 *
 * `name` is `'AbortError'`, so every `err.name === 'AbortError'` check already written
 * treats it correctly. Test the name, not the class: an `Error` and not a `DOMException`,
 * because React Native has no such class.
 */
export class AparteElicitationAbortError extends Error {
    /**
     * Which of the two ways it ended.
     *
     * `'no-presenter'` is a developer's setup problem and `'aborted'` is a person
     * stopping something; a host that reports them the same way reports a bug as a
     * user action. The distinction is why this carries a field at all.
     */
    readonly reason: 'aborted' | 'no-presenter';

    constructor(reason: 'aborted' | 'no-presenter' = 'aborted') {
        super(
            reason === 'no-presenter'
                ? 'No elicitation presenter is mounted, so the request could not be shown.'
                : 'The request ended without an answer.',
        );
        this.name = 'AbortError';
        this.reason = reason;
    }
}

/**
 * Presents an elicitation request and resolves with the user's response, or rejects
 * with {@link AparteElicitationAbortError} when it ends without one.
 * Registered per config instance via `aparteGlobalConfig.setElicitationPresenter`
 * (the `<aparte-elicitation>` Web Component is the default presenter).
 */
export type AparteElicitationPresenter = (request: AparteElicitationRequest) => Promise<AparteElicitationResult>;
