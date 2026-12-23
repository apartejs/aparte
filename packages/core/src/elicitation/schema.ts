/** What a question collects: data alone, so a chat with no page asks with it too. */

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
