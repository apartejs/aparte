/**
 * Type-only guard: the `aparte-*` custom elements must be usable in JSX by a
 * consumer of `@aparte/react` — under **React 19**, which this example pins
 * (the wrapper itself is developed against @types/react 18, where the legacy
 * global `JSX` namespace still resolves and hides the problem).
 *
 * Slotting a custom composer is the realistic case: it re-declares the shell
 * the wrapper renders by default. Nothing imports this file — `tsc --noEmit`
 * checking it is the whole point.
 *
 * The negative half below is the half that proves the typing does anything. Every
 * `@ts-expect-error` FAILS THE BUILD if the error stops happening, so a regression
 * that quietly widens an attribute back to `any` cannot pass here. Before this, the
 * intrinsics were nine entries typed `any`: the tags resolved and no attribute on any
 * of them was ever checked.
 */

import { AparteChat, createAparteElement } from '@aparte/react';
// A plugin describes its OWN element, in its own package, and so does our kit. `@aparte/react`
// deliberately does not: a wrapper types what it depends on, and it depends on neither.
import { optionElement, selectElement } from '@aparte/kit';
import { modelSelectorElement } from '@aparte/plugin-model-selector';

const Select = createAparteElement(selectElement);
const Option = createAparteElement(optionElement);
const ModelSelector = createAparteElement(modelSelectorElement);

export function CustomComposerChat() {
    return (
        <AparteChat
            composer={
                <div className="aparte-composer-shell">
                    <aparte-composer-input placeholder="Ask anything…" max-height={320} />
                    <div className="aparte-composer-row">
                        <aparte-composer-toolbar>
                            <Select placeholder="Pick a model" searchable value="gpt-6-luna">
                                <Option value="gpt-6-luna">GPT-6 Luna</Option>
                                <Option value="llama-3.1-8b" disabled>Llama 3.1 8B</Option>
                            </Select>
                        </aparte-composer-toolbar>
                        <aparte-composer-send />
                    </div>
                </div>
            }
        />
    );
}

/** Standard HTML props still reach an aparté tag: className, style, id, ref. */
export function StyledParts() {
    return (
        <aparte-chat-viewport className="my-transcript" scroll-threshold={64}>
            <aparte-chat-bubble message-id="a1" data-role="assistant" timestamp={Date.now()} streaming="" />
            <aparte-chat-status visible="" text="Searching the docs…" />
        </aparte-chat-viewport>
    );
}

/**
 * A presence attribute is `'' | undefined`, never `boolean`.
 *
 * React stringifies what it sets on a custom element, so `open={false}` would
 * render `open="false"` — and an element testing `hasAttribute` reads that as ON.
 * The wrapper's own bubble rendering already wrote `streaming={… ? '' : undefined}`;
 * the type is what makes that the only spelling.
 */
export function PresenceAttributesAreNotBooleans() {
    return (
        <>
            {/* @ts-expect-error `false` would render open="false", which reads as on */}
            <aparte-launcher open={false} />
            {/* @ts-expect-error same trap, and the one the bubble rendering hit first */}
            <aparte-chat-bubble streaming={true} />
        </>
    );
}

/** An attribute that does not exist is now an error, where `any` accepted anything. */
export function UnknownAttributesAreRejected() {
    return (
        <>
            {/* @ts-expect-error there is no `placehodler` — the typo used to be silent */}
            <aparte-composer-input placehodler="Ask anything…" />
            {/* @ts-expect-error `<aparte-launcher>` has no `multiple`; that is the file picker's */}
            <aparte-launcher multiple="" />
        </>
    );
}

/**
 * A PLUGIN's element, described by the plugin and made a component here — the same checks as a core
 * element's. A third-party plugin describes its own the same way: nothing about ours is privileged.
 */
export function PluginElementIsTyped() {
    return (
        <>
            <ModelSelector persist searchable placeholder="Pick a model" />
            {/* @ts-expect-error `multiple` belongs to the file picker, not to this element */}
            <ModelSelector multiple="" />
        </>
    );
}

/** And a tag aparté does not define stays unknown. */
export function UnknownTagsAreRejected() {
    // @ts-expect-error not an element this library defines
    return <aparte-model-selectorr />;
}
