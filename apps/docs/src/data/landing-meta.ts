/**
 * The landing page's title and description — ONE copy.
 *
 * There were four before this file: the `<title>`, `<meta name="description">`,
 * the Open Graph pair, the Twitter pair, and a fifth hardcoded inside
 * `src/pages/og/[...slug].ts` for the social card. The card's copy had already
 * drifted — it was missing the closing "Zero third-party dependencies." clause, and
 * because astro-og-canvas bakes the string into a PNG, the image people saw when
 * they shared the link literally said less than the text tags beside it.
 *
 * The comment in that file asked the next person to keep the two in step by hand.
 * They went out of step twice in one afternoon. So: one export, imported by both.
 */

/*
 * No figure in these strings. "6 kinds of content in one turn" was counted from the segment
 * list and read as a cap on a library whose turns also draw cards, charts, formulas and
 * diagrams; what the page offers is said in words instead.
 */

export const LANDING_TITLE = 'AI Chat Web Components: your backend, tools, cards | aparté';

export const LANDING_DESCRIPTION =
    'Open-source AI chat Web Components for React, Vue, Svelte, Angular or HTML: '
    + 'your OpenAI-compatible backend, tool calls, results drawn as interactive cards.';

/**
 * What the home's 1200x630 picture shows, for `og:image:alt`: written from the picture as
 * scripts/shoot-share.mjs draws it. An alt that describes the card before it is worse than none.
 */
export const LANDING_IMAGE_ALT =
    '“AI chat, drawn with your own components”, over three chats asking the same question, '
    + 'whether to book a table: in shadcn/ui, in aparté’s own look between two brass parentheses, and in Angular Material.';

/*
 * The card of a page that has no title of its own to show (the changelog, /compose/): the claim big,
 * who it is for small. The home's picture says the same claim, so the two are one string.
 */
export const LANDING_CARD_TITLE = 'AI chat, drawn with your own components';

export const LANDING_CARD_BODY =
    'Streaming replies, tools a person approves, results as cards. React, Vue, Svelte, Angular or plain HTML.';
