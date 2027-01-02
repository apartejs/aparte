/**
 * Every translatable string core itself renders — the CLOSED list.
 *
 * Core keeps only the English default in memory (`APARTE_DEFAULT_LOCALE`); other
 * languages arrive through `aparteGlobalConfig.setLocale()`.
 *
 * Closed, and an alias rather than an interface, on purpose. It has no index
 * signature: `AparteConfig.t(key: keyof AparteLocale)` is only checked at compile time
 * while `keyof` stays a union of literals, and an index signature would widen it to
 * `string` so that EVERY literal typechecks. A misspelled key would then compile, `t()`
 * would return `''` at runtime, and the UI would render an empty label with no error.
 *
 * The open half is {@link AparteLocaleExtensions}, and an ALIAS is what lets the two
 * meet: TypeScript gives a type alias an implicit index signature and an interface
 * none, so only this form is assignable to the extensions record that
 * `setLocale`/`extendLocale` accept and `getLocale` returns.
 *
 * Eleven keys here are rendered by no core file — the artifact card's six, its two
 * sandbox lines, the compaction summary's title, the approval mode picker's label and the
 * model selector's placeholder, all drawn by a plugin. They belong in this bag anyway: the
 * locale is one flat object every package shares, so a translator fills one record and
 * `@aparte/locales` needs no companion per plugin. They are the
 * exception rather than the pattern, though, and a closed one: a plugin of your own
 * reads its strings off `getLocale()` and defaults them at the call site (the
 * localization guide shows it), and `check:locale-keys` holds those eleven in
 * `PLUGIN_OWNED` and refuses a twelfth. The reason is that a key here is a published name
 * before it is a word: it ships in every locale package, and the frozen surface then
 * keeps it for two releases.
 */
export type AparteLocale = {
    // --- Input Area ---
    inputPlaceholder: string;
    sendButton: string;

    // --- Message Actions ---
    copy: string;
    copied: string;
    retry: string;

    // --- Status Indicators ---
    /** The label of a reasoning block, live or settled (default: "Thinking") */
    thinking: string;
    /** What the status line says while a reply is being written, when it carries no `text` (default: "Typing") */
    typing: string;
    /** The quiet note under a reply the model stopped at its length limit, when the provider said so (default: "Cut off at the model’s length limit.") */
    responseCutOff?: string;
    /** The quiet note under a reply the page closed on while it was being written, saved as it stood (default: "This reply was interrupted.") */
    responseInterrupted?: string;
    /** The button in that note that asks the model to carry the reply on, where its provider can (default: "Continue") */
    continueReply?: string;
    error: string;
    /**
     * What a person reads in place of an error's own message, chosen by its code; the
     * message itself goes to the console. NET_OFFLINE and NET_ERROR (default: "The
     * assistant can’t be reached right now. Try again in a moment.").
     */
    errorUnreachable?: string;
    /** NET_TIMEOUT (default: "The reply took too long. Try again in a moment."). */
    errorTimeout?: string;
    /** CONFIG_INVALID_KEY, a 401 or a 403 — a key, or an app's own endpoint refusing the session (default: "The assistant isn’t allowed to answer right now."). */
    errorRefused?: string;
    /** USAGE_RATE_LIMIT, a 429 (default: "Too many requests right now. Try again in a moment."). */
    errorRateLimited?: string;
    /** USAGE_CONTEXT_EXCEEDED, once the conversation no longer fits the model (default: "This conversation is too long for the model. Start a new one."). */
    errorTooLong?: string;
    /** USAGE_TOO_LARGE, a 413: the message (its text, its files) is larger than the server takes (default: "This message is too large to send. Remove a file or send a shorter one."). */
    errorTooLarge?: string;
    /** PROVIDER_ERROR and PROVIDER_UNAVAILABLE, a failing or busy provider (default: "The assistant couldn’t answer. Try again in a moment."). */
    errorFailed?: string;
    /** A request refused as malformed, a policy refusal, a provider set up so it cannot answer, a wrong model, a tool that crashed, an unknown error: a retry would not help (default: "The assistant couldn’t answer this request."). */
    errorNoAnswer?: string;
    running: string; // Terminal running state

    // --- Terminal ---
    run: string; // "Run" button

    // --- Files ---
    file: string; // Generic "File" label

    // --- Role Names ---
    /** Display name shown above the user's messages (default: "You") */
    roleNameUser: string;
    /** Display name shown above the assistant's messages (default: "Assistant") */
    roleNameAssistant: string;

    // --- Aria labels (bubble / message) ---
    yourMessage: string;
    assistantResponse: string;
    messageActions: string;

    // --- Action buttons ---
    edit: string;
    editConfirm: string;
    editCancel: string;
    /** The button and the bubble action `setupQuoteSelection()` adds, which quote a reply into the composer (default: "Quote"). */
    quoteSelection?: string;
    /** What a screen reader hears once a quote is in the composer (default: "Quote added to your message"). */
    quoteAdded?: string;
    feedbackPositive: string;
    feedbackNegative: string;
    previousResponse: string;
    nextResponse: string;
    /** The yes of an approval: the verb its question asks with (default: "Allow") */
    approveTool?: string;
    /** The no of an approval (default: "Deny") */
    rejectTool?: string;
    /** Aria-label / tooltip for the message info ("i") action button (default: "Details") */
    messageInfo?: string;

    // --- Conversation list ---
    /** Default title for a new conversation (default: "New Chat") */
    newChat: string;
    /** Read by a screen reader while the conversation list is on its way (default: "Loading conversations") */
    loadingConversations: string;
    /** The conversation list's line when its filter matches no title (default: "No conversation matches") */
    conversationSearchEmpty?: string;
    /** Accessible name of the conversation list, a navigation landmark (default: "Conversations") */
    conversationList?: string;
    /** Read by a screen reader while a conversation's messages are on their way (default: "Loading the conversation") */
    loadingConversation: string;
    /**
     * The "Delete" item of a row's menu (default: "Delete"). The menu is named after
     * the row, so the item carries only the verb.
     */
    deleteConversation: string;
    /** The "Archive" item of a row's menu (default: "Archive") */
    archiveConversation?: string;
    /** The same item on an archived row (default: "Unarchive") */
    unarchiveConversation?: string;
    /** Accessible name of the ⋯ button that opens a row's menu, before the title of its conversation (default: "Conversation actions") */
    conversationActions?: string;
    /** What a screen reader hears with a row whose conversation an AI is answering in (default: "Answering") */
    conversationRunning?: string;
    /** What a screen reader hears with a row whose turn waits for the person (default: "Waiting for you") */
    conversationWaiting?: string;
    /** A conversation row's state, heard with its title, while its turn waits behind another conversation's (default: "Queued"). */
    conversationQueued?: string;
    /** A conversation row's state, heard with its title, when a reply ended there and nobody has opened it since (default: "New reply"). */
    conversationUnread?: string;
    /** The "Rename" item of a row's menu (default: "Rename") */
    renameConversation?: string;
    /** Accessible name of the inline input a rename opens (default: "Conversation title") */
    conversationTitle?: string;
    /** The "Pin" item of a row's menu (default: "Pin") */
    pinConversation?: string;
    /** The same item on a pinned row (default: "Unpin") */
    unpinConversation?: string;
    /**
     * The "Move to…" item of a row's menu, when the list has `moveTargets` (default:
     * "Move to…"). Choosing it lists the groups the conversation can go to, in the menu.
     */
    moveConversation?: string;
    /**
     * Not read since 2.0: the list of groups is a step of the row's menu, named by its entry.
     * @deprecated Use `moveConversation`.
     */
    moveConversationTo?: string;
    /** The item that takes a row out of its group (default: "Remove from “{group}”"). `{group}` is the group's label. */
    removeFromGroup?: string;
    /** The name of the corner where `showToast` messages appear, for assistive technology (default: "Notifications"). */
    notifications?: string;
    /** The button that closes a `showToast` message (default: "Dismiss"). */
    dismissNotification?: string;
    /**
     * The question asked before a delete (default: "Delete “{title}”?"). `{title}` is
     * replaced with the row's title; a delete is the one action of the menu that asks
     * first, because it is the one that cannot be undone.
     */
    deleteConversationConfirm?: string;
    /** The button that declines that question (default: "Cancel") */
    cancel?: string;
    /** Heading of the pinned rows, which come first (default: "Pinned") */
    conversationGroupPinned?: string;
    /** Heading of the rows updated today (default: "Today") */
    conversationGroupToday?: string;
    /** … yesterday (default: "Yesterday") */
    conversationGroupYesterday?: string;
    /** … in the seven days before that (default: "Previous 7 days") */
    conversationGroupWeek?: string;
    /** … in the thirty days before that (default: "Previous 30 days"). Older rows are headed by their month, formatted with `tag`. */
    conversationGroupMonth?: string;

    // --- Scroll rail ---
    /** Accessible name of `<aparte-scroll-rail>`, the ticks beside the transcript (default: "Conversation outline") */
    scrollRailLabel?: string;
    /** Accessible name of `<aparte-sidebar>` (default: "Conversations") */
    sidebarLabel?: string;
    /** Accessible name of the seam between a split's two panes (default: "Resize the panes") */
    splitHandleLabel?: string;
    /** Accessible name of the row of tabs of `<aparte-views>` (default: "Beside the chat") */
    viewsLabel?: string;
    /** The button of that row that lists the views to open (default: "Open a view") */
    viewOpen?: string;
    /** The button of a tool's line that opens it in a view; `{view}` is its kind (default: "Open in {view}") */
    viewOpenIn?: string;
    /** The cross of a tab; `{view}` is what it says (default: "Close {view}") */
    viewClose?: string;
    /** What the pane says while no view is open, above the ones there are (default: "What goes beside the chat?") */
    viewsEmpty?: string;
    /** Said when the agent has worked in a view that is out of sight; `{view}` is its tab (default: "New: {view}") */
    viewsNew?: string;
    /** Over what the conversation has to open beside it: its documents, its sub-agents (default: "In this conversation") */
    viewsInConversation?: string;
    /** The button that goes back to the chat, where one side shows at a time (default: "Back to the chat") */
    viewsBack?: string;
    /** The line where `<aparte-browser>` takes an address (default: "Address of the page") */
    browserAddress?: string;
    /** Its button to the address before (default: "Back") */
    browserBack?: string;
    /** Its button to the address after (default: "Forward") */
    browserForward?: string;
    /** Its button that reads the page again (default: "Reload") */
    browserReload?: string;
    /** Its button that opens the page in the person's own browser (default: "Open in a new tab") */
    browserOutside?: string;
    /** What it says while no page is open (default: "Type an address to open a page") */
    browserEmpty?: string;
    /** Accessible name of `<aparte-launcher>`'s button while the chat is closed, when it shows no `label` (default: "Open the chat") */
    launcherOpen?: string;
    /** Accessible name of `<aparte-launcher>`'s button while the chat is open, and of the ✕ in its header (default: "Close the chat") */
    launcherClose?: string;
    /** Title of `<aparte-launcher>`'s header when the element sets no `heading` (default: "Chat") */
    launcherHeading?: string;
    /** Accessible name of the button in `<aparte-launcher>`'s header that enlarges the chat (default: "Expand the chat") */
    launcherMaximize?: string;
    /** Accessible name of the same button while the chat is enlarged: it brings it back to its card (default: "Shrink the chat") */
    launcherRestore?: string;
    /**
     * Accessible name of the transcript itself (default: "Transcript").
     *
     * The scroll surface is a tab stop, because in WebKit a scrollable region that is
     * not focusable cannot be scrolled from the keyboard at all. A tab stop with no
     * name is announced as "group", so the name ships with the tab stop, not after it.
     */
    transcript?: string;

    // --- Elicitation (the panel a tool's question is asked in) ---
    /** The free-text fallback option in a choice (default: "Other…") */
    elicitationOther?: string;
    /** Placeholder of the free-text input that option reveals (default: "Type your answer…") */
    elicitationOtherPlaceholder?: string;
    /** Accessible name of that input, which has no visible label (default: "Custom answer") */
    elicitationOtherLabel?: string;
    /**
     * The send button while a question panel is open, where it submits an ANSWER
     * rather than sending a message (default: "Submit").
     */
    submitButton?: string;
    /**
     * The cancel/stop button that replaces send while a turn is streaming
     * (default: "Stop").
     *
     * The button carries no visible text — this string is its `aria-label` and its
     * `title`.
     */
    stopButton?: string;
    /**
     * The line over the messages written during a reply, waiting for it to end
     * (default: "Sent when the reply ends"). Also the list's accessible name. Shown only with
     * `setQueueWhileStreaming(true)`.
     */
    queueLabel?: string;
    /** The button that takes a queued message back into the field (default: "Edit"). */
    queueEdit?: string;
    /** The button that removes a queued message (default: "Remove"). */
    queueRemove?: string;
    /**
     * The tag a `recommended` option wears beside its label (default: "Recommended").
     * Said, not only tinted: a tint is a hint the eye may miss and a screen reader
     * never gets.
     */
    elicitationRecommended?: string;
    /**
     * The affordance that declines the request (default: "Skip").
     *
     * "Skip" reads as "skip THIS one" on a form of several questions, while it
     * declines the whole request — including questions already answered. That is MCP's
     * `decline`. The receipt shows the outcome unambiguously (one declined row, no
     * question attached), so the label does not have to carry the warning and stays the
     * short conventional word.
     */
    elicitationSkip?: string;
    /** Label of the button that puts an open question or approval aside, to read the transcript behind it (default: "Hide for now") */
    elicitationHide?: string;
    /** The one-line bar an aside panel leaves, which brings it back (default: "Waiting for your answer") */
    elicitationWaiting?: string;
    /** Affirmative choice of a yes/no question (default: "Yes") */
    elicitationYes?: string;
    /** Negative choice of a yes/no question (default: "No") */
    elicitationNo?: string;
    /** Read with the tab of a question already answered, in a form of several: its tick is silent (default: "Answered") */
    elicitationAnswered?: string;
    /** Last-resort accessible name for a free-text answer (default: "Your answer") */
    elicitationAnswerLabel?: string;
    /**
     * Placeholder for the free-text arm of an approval (default: "Or tell it what to
     * do instead…").
     *
     * The refusal's REASON, in the user's words, which the model reads because a
     * refusal hands it a turn.
     */
    approvalInstructionPlaceholder?: string;
    /**
     * The question an approval asks (default: "Allow {tool}?").
     *
     * `{tool}` is replaced with the call as its row names it: the tool's label when the
     * app declared one (`registerToolDisplay`), else its identifier, then what the call
     * targets. "Allow" reads with either — "Run" read a label that is an action twice
     * ("Run Run command…"). A placeholder rather than three concatenated fragments,
     * because word order is the first thing a translation changes.
     */
    approvalAsk?: string;
    /** Added to the question about a call the person had allowed when the page closed before its end was saved. */
    approvalMayHaveRun?: string;
    /**
     * The question an approval asks when a sub-agent's call is asking (default:
     * "Allow {tool} for {agent}?").
     *
     * `{agent}` is replaced with the name the sub-agent was started with, `{tool}` as in
     * `approvalAsk`. A sub-agent with no name is asked about with `approvalAsk`: its id is
     * not a word for a person.
     */
    approvalAskBy?: string;
    /**
     * Accessible name of the viewport's scroll-to-bottom button (default:
     * "Scroll to bottom").
     *
     * The button is icon-only, so this string is the whole of what a screen-reader
     * user hears there.
     */
    scrollToBottom?: string;
    /**
     * Accessible name of the `<aparte-suggestions>` group of prompt starters. Optional
     * for the same reason as the keys above: a locale written before the element existed
     * keeps working, and the built-in English fills the gap.
     */
    suggestionsLabel?: string;
    /** Accessible name of the `<aparte-context>` gauge. Optional, like the keys above. */
    contextLabel?: string;
    /**
     * The rows of the panel the `<aparte-context>` gauge opens, each a share of the window
     * (defaults: "System prompt", "Tools", "Summary", "Messages", "Other", "Free", "Total").
     * "Other" is what the estimate cannot attribute: a server loop's own prompt and tools,
     * the chat template's tokens, the estimate's own error.
     */
    contextSystem?: string;
    /** The panel's row for the tool definitions sent with the request (default: "Tools"). */
    contextTools?: string;
    /** The panel's row for the summary of a compacted history (default: "Summary"). */
    contextSummary?: string;
    /** The panel's row for the messages the model reads after the summary (default: "Messages"). */
    contextMessages?: string;
    /** The panel's row for what the estimate cannot attribute (default: "Other"). */
    contextOther?: string;
    /** The panel's row for the room left in the window (default: "Free"). */
    contextFree?: string;
    /** The panel's last row, the total against the window (default: "Total"). */
    contextTotal?: string;
    /**
     * What the panel says when the compactor can tell what compacting would do; `{n}` is
     * the tokens it would free (default: "Compacting now would free ~{n} tokens").
     */
    contextReclaim?: string;
    /** The panel's button that compacts the conversation now (default: "Compact now"). */
    contextCompactNow?: string;
    /**
     * The separator drawn above the first message the model still reads verbatim, once
     * the messages before it were summarised for the model; `{n}` is how many
     * (default: "{n} messages summarised for the model"). The messages stay on screen.
     */
    checkpointCount?: string;
    /** The same separator when exactly one message was summarised (default: "1 message summarised for the model"). */
    checkpointCountOne?: string;
    /**
     * The separator drawn in place of a message written by an older compaction, which
     * kept no count (default: "Earlier messages were summarised").
     */
    checkpointLegacy?: string;
    /** Accessible name of the separator's group (default: "Context summary"). */
    checkpointGroup?: string;
    /** The button that opens the summary under the separator (default: "Show summary"). */
    checkpointShow?: string;
    /** The same button while the summary is open (default: "Hide summary"). */
    checkpointHide?: string;
    /** The button that brings the original messages back to the model (default: "Restore"). */
    checkpointRestore?: string;
    /** The question Restore asks before it acts (default: "Send the original messages to the model again?"). */
    checkpointRestoreConfirm?: string;
    /** What the separator says while the summary is being written (default: "Summarising the context…"). */
    checkpointPending?: string;
    /** What the separator says when the summary could not be written (default: "Couldn’t summarise the context"). */
    checkpointFailed?: string;
    /**
     * What the pill says while the decision is being made elsewhere (default:
     * "Waiting").
     *
     * The pill is the anchor, not the control — so it has to say WHY nothing is
     * happening. A pill that just sits there while the answer is expected at the
     * composer is the one thing this placement can get wrong.
     */
    approvalWaiting?: string;
    /**
     * The words in a tool call's state badge.
     *
     * A WORD and not only a glyph, which is what every current implementation shows
     * ("Pending", "Running", "Completed", "Error"). A bare cross beside a name reads as
     * a button that removes something: a state must not be mistaken for an
     * affordance.
     */
    toolRunning?: string;
    /**
     * The tool row's word for a call that waits its turn: it starts only once the calls the
     * model made before it let it — one that keeps its place, any call still running when this
     * one keeps its place, or one waiting for an answer — or once a paused run resumes. Not
     * the word for a call waiting for a person, `approvalWaiting` (default: "Queued").
     */
    toolQueued?: string;
    toolCompleted?: string;
    toolRejected?: string;
    toolStopped?: string;
    /** The tool row's word when the handler threw — a crash, not a refusal nor a stop (default: "Failed"). */
    toolFailed?: string;
    /** Label above a tool call's arguments (default: "Input") */
    toolInput?: string;
    /** Label above a tool call's result (default: "Output") */
    toolOutput?: string;
    /**
     * The note after a refused call's state word, quoting what the person typed instead
     * (default: "You said: “{instruction}”"). The model reads its own sentence; this is
     * the person's words given back to them.
     */
    toolRejectedSaid?: string;
    /** The note on a call an approval policy refused, not a person (default: "Denied by policy"). */
    toolRefusedByPolicy?: string;
    /** The note on a call not run because an earlier call of the same step was refused (default: "Not run: an earlier call was denied"). */
    toolNotRunAfterRefusal?: string;
    /** The note of a call skipped because one before it in the same step failed (default: "Not run: an earlier call failed") */
    toolNotRunAfterFailure?: string;
    /** The note on a call whose handler outlived its timeout (default: "Timed out"). */
    toolTimedOut?: string;
    /** The note on a call nothing on this page can run — no handler for it (default: "Not available here"). */
    toolUnavailable?: string;
    /** The note on a call that needed an approval nobody could give — no approval channel (default: "No one could allow it"). */
    toolNoApprover?: string;
    /** The note on a call stopped by its tool's own turn limit (default: "Turn limit reached"). */
    toolTurnLimit?: string;
    /** The note on a call that was running when the page closed or left the conversation (default: "Page closed mid-run; it may have finished"). */
    toolPageClosed?: string;
    /**
     * The line a reply ends on when it has used its steps (`maxTurns`), after the model said where it
     * stands; `{n}` is how many (default: "Paused after {n} steps. Write to go on.").
     */
    maxTurnsReached?: string;
    /** The same, when the model made the same calls again and again with the same results (default: "Paused: the last steps kept giving the same result. Write to go on."). */
    turnsRepeating?: string;
    /** Under a reply that cites sources, and in a chip's name: how many; `{n}` is the count (default: "{n} sources"). */
    sourcesCount?: string;
    /** The same for one source (default: "1 source"). */
    sourcesOne?: string;
    /** The card a citation chip opens (default: "Sources"). */
    sourcesCard?: string;
    /** The card's button to the previous source (default: "Previous source"). */
    sourcePrevious?: string;
    /** The card's button to the next source (default: "Next source"). */
    sourceNext?: string;
    /** Read out when the card turns a page; `{i}` and `{n}` (default: "Source {i} of {n}"). */
    sourcePosition?: string;
    /** After a source's link, for screen readers (default: "(opens in a new tab)"). */
    opensInNewTab?: string;
    /**
     * A picture the image policy held: its link's tooltip, and its name when the picture has
     * no description. `{host}` is where it would load from (default: "Load the image from
     * {host}").
     */
    imageLoad?: string;
    /** Its name when it has a description; `{alt}` is that description (default: "Load the image “{alt}” from {host}"). */
    imageLoadNamed?: string;
    /**
     * `@aparte/plugin-ask-user`: the receipt's line when the person declined to answer
     * (default: "You declined to answer."). The model reads `ASK_USER_DECLINED`, its own
     * sentence; this is the person's.
     */
    questionDeclined?: string;
    /** `@aparte/plugin-artifacts`: a `create_artifact` call that was refused, stopped or failed (default: "Not created"). */
    artifactNotCreated?: string;
    /**
     * A settled reasoning block's label when the app shows durations (`showDuration`)
     * (default: "Thought for {duration}"). `{duration}` is formatted by `Intl` in the
     * locale's `tag`: "8s", "1m 12s".
     */
    thoughtFor?: string;
    /** A settled reasoning block's label (default: "Thought") — and with `showDuration`, when no timing came with it. */
    thought?: string;
    /** The line over a fold of steps while they run (default: "Working…") */
    turnWorking?: string;
    /** The line over a finished fold (default: "Worked {duration}") */
    turnWorked?: string;
    /** The line over a finished fold with no timing, a stored turn (default: "Used {tools}") */
    turnUsed?: string;
    /** How many tools a fold used, as `category:form` pairs (default: "one:{n} tool|other:{n} tools") */
    turnTools?: string;
    /** the row a thumbs-down opens (default: "What went wrong?"). */
    feedbackReasonTitle?: string;
    /** closes that row (default: "Not now"). */
    feedbackReasonDismiss?: string;
    /** the menu's line while a list is on its way (default: "Loading…"). */
    triggersLoading?: string;
    /** a search that found nothing (default: "No results"). */
    triggersEmpty?: string;
    /** a list that failed (default: "This list could not be loaded"). */
    triggersError?: string;
    /** the row under a list that failed (default: "Retry"). */
    triggersRetry?: string;
    /** the row that leaves a submenu on a phone (default: "Back"). */
    triggersBack?: string;
    /** /new (default: "Start a new conversation"). */
    triggersCommandNew?: string;
    /** /stop (default: "Stop the reply"). */
    triggersCommandStop?: string;
    /** /retry (default: "Retry the last reply"). */
    triggersCommandRetry?: string;
    /** /copy (default: "Copy the last reply"). */
    triggersCommandCopy?: string;
    /** /compact, from plugin-compaction (default: "Summarise the earlier messages"). */
    triggersCommandCompact?: string;
    /** /compact with nothing to summarise (default: "There is nothing to compact yet"). */
    triggersCompactNothing?: string;
    /** /compact during a reply (default: "Wait for the reply to finish"). */
    triggersCompactBusy?: string;
    /** /compact on a model that does not say its context size (default: "This model does not say how much it can read"). */
    triggersCompactNoWindow?: string;
    /** /compact that failed (default: "The summary could not be written"). */
    triggersCompactFailed?: string;
    /** /model, from plugin-model-selector (default: "Change the model"). */
    triggersCommandModel?: string;
    /** /approval, from plugin-approval (default: "Change the approval mode"). */
    triggersCommandApproval?: string;
    /** Accessible name for the group of approval options (default: "Your decision") */
    approvalOptionsLabel?: string;
    /**
     * Heading over the call's arguments in the approval panel (default: "Arguments").
     *
     * The arguments are the thing actually being approved, so the panel shows them
     * under this heading. Same word family as {@link toolInput} and deliberately not
     * that key: that one heads a section of a transcript row, this one heads a
     * decision.
     */
    approvalArgsLabel?: string;

    /**
     * The composer's attach-file button (default: "Attach file").
     *
     * Read by `aparte-composer-add-attachment` as `t('actionUpload')`.
     */
    actionUpload?: string;
    /**
     * The ✕ on a pending attachment, named after the file it drops (default:
     * "Remove {name}").
     *
     * `{name}` is substituted with the file's own name — the convention
     * `approvalAsk` and `deleteConversationConfirm` already use. The button is
     * icon-only, so this string is the whole of what a screen-reader user hears.
     */
    removeAttachment?: string;
    /**
     * The accessible name of a message whose bubble carries a `name` — a human agent, a
     * second assistant (default: "Message from {name}"). `{name}` is that name. Without one
     * the bubble is named after its role: `yourMessage` or `assistantResponse`.
     */
    messageFrom?: string;

    // --- The searchable <aparte-select>, the primitive the model selector wears ---
    /**
     * Placeholder of a searchable select's filter field (default: "Search…").
     *
     * VISIBLE text, which is what separates it from most of this file.
     */
    selectSearchPlaceholder?: string;
    /** Accessible name of that filter field, which has no visible label (default: "Search options") */
    selectSearchLabel?: string;
    /** What an option group shows while its options are being fetched (default: "Loading…") */
    loading?: string;

    // --- Plugin chrome — read by `@aparte/plugin-model-selector` and
    // `@aparte/plugin-approval`, declared here for the same reason as the Artifacts
    // block below: a locale package translates one bag, not one per plugin. ---
    /**
     * The `<aparte-model-selector>` trigger before a model is picked (default:
     * "Select a model…"). The one string that element takes from the locale.
     */
    modelSelectorPlaceholder?: string;
    /**
     * Accessible name of `@aparte/plugin-approval`'s mode switch (default: "Approval
     * mode"). The switch is an `<aparte-select>` with no visible label, so this string
     * is the whole of what a screen-reader user hears there.
     */
    approvalModeLabel?: string;

    // --- Artifacts — read by `@aparte/plugin-artifacts`, which draws the card. The
    // strings stay here because the locale is data every package shares (the
    // approval and ask-user plugins' keys live here too), and a locale package
    // translates one bag, not one per plugin. ---
    /**
     * The artifact card's download button (default: "Download").
     *
     * Like `stopButton`, this string is a `title` and an `aria-label` on an
     * icon-only button.
     */
    download?: string;
    /** The artifact card's Open button, when the app asked for it (default: "Open") */
    openArtifact?: string;
    /** The document panel's Close button (default: "Close") */
    closeArtifact?: string;
    /** Which version of a document the panel shows, for assistive technology: `{n}` is the version, `{total}` how many there are (default: "Version {n} of {total}") */
    artifactVersion?: string;
    /** The document panel's button to the version before, and the arrow under a message its person edited (default: "Previous version") */
    previousVersion?: string;
    /** The document panel's button to the version after, and the arrow under a message its person edited (default: "Next version") */
    nextVersion?: string;
    /** A model's context window under its name in the model selector's `details` — `{n}` is the size (default: "{n} context") */
    modelContextWindow?: string;
    /**
     * The artifact card's two tabs (defaults: "Preview" / "Code").
     *
     * These two are visible text on the card.
     */
    preview?: string;
    code?: string;
    /**
     * A binary artifact being produced, and the same artifact's preview being rebuilt
     * after a reload (defaults: "Generating…" / "Rebuilding preview…").
     *
     * Both are read by `@aparte/plugin-artifacts`: `generating` is the subtext of a binary
     * artifact being produced and the `aria-label` of the artifact card's streaming pulse.
     */
    generating?: string;
    rebuildingPreview?: string;
    /**
     * What the preview pane says before anybody presses Preview (default: "Press
     * Preview to run this artifact.").
     *
     * The pane is empty on purpose — a previewable artifact is model-authored code
     * and mounting it unasked would execute it — so this sentence is the whole of
     * what the reader sees there.
     */
    previewPending?: string;
    /**
     * A binary artifact whose sandbox run failed: the heading, and the hint under it
     * (defaults: "The sandbox failed during generation." / "Common cause: …").
     *
     * The message BETWEEN them is the sandbox's own error text and stays untranslated
     * on purpose — it is the tool's output, not the library's copy.
     */
    sandboxError?: string;
    sandboxErrorHint?: string;

    // --- Metadata ---
    /**
     * BCP-47 language tag for `Intl` formatting — `'fr-FR'`, `'ja-JP'`, `'en-US'`.
     *
     * A locale is otherwise a bag of STRINGS, and a clock is not a string: it is a
     * format. The tag is what the library's `Intl` calls (the timestamp above every
     * message) use, instead of the BROWSER's locale, which is not necessarily the
     * locale the app chose.
     *
     * A tag and NOT an `hour12` flag, deliberately. A flag answers one question for
     * one call site; a tag answers every question `Intl` can be asked — hour cycle,
     * date order, month names, decimal separator, relative time, list joining — for
     * every locale, including the ones nobody here can enumerate. `direction` next
     * door is the precedent: this section holds how a language BEHAVES, not what its
     * words are.
     *
     * Undefined on purpose in the English default: `undefined` means "follow the
     * browser", which is the right default for a library. A locale that declares a tag pins the formatting — if you
     * have chosen French strings, French formatting is what you meant.
     */
    tag?: string;
    /**
     * Reading direction — `'ltr'` or `'rtl'`. Written as `dir` onto the viewport's
     * scroll container and onto `<aparte-composer>`, so everything inside inherits it.
     *
     * Undefined on purpose in the English default, for the reason `tag` above is:
     * `undefined` means "follow the host": core writes no `dir` of its own, so the
     * host's direction (`<html dir="rtl">`) inherits, which is what a library should
     * do with a decision the page has already taken.
     *
     * A locale that wants the direction PINNED still declares it, and that is the
     * case it exists for: `@aparte/locale-ar` would say `'rtl'` whatever the page
     * around it does. `setLocale` replaces the object wholesale, so nothing merges a
     * default back in.
     */
    direction?: 'ltr' | 'rtl';
};

/**
 * The extension half: any other key a plugin or an app wants to carry.
 *
 * Kept separate from {@link AparteLocale} on purpose: an index signature on
 * `AparteLocale` itself would widen `keyof AparteLocale` to `string`, so `t()` would
 * typecheck every literal and a misspelled key would render an empty label with no
 * error.
 *
 * The two halves: {@link AparteLocale} is CLOSED — it is the list
 * `t()` keys on — and this is the open bag beside it. {@link AparteConfig.setLocale}
 * and {@link AparteConfig.extendLocale} accept the intersection, so a plugin still
 * ships its own strings in the same object; only `t()` stays narrow, which is where
 * the typo has to be caught.
 */
export type AparteLocaleExtensions = Record<string, string | undefined>;

/**
 * Default English Locale (Zero-dependency)
 * Hardcoded to ensure the core works out-of-the-box.
 */
export const APARTE_DEFAULT_LOCALE: AparteLocale = {
    inputPlaceholder: "Type a message…",
    sendButton: "Send",
    copy: "Copy",
    copied: "Copied!",
    retry: "Retry",
    thinking: "Thinking",
    elicitationOther: "Other…",
    elicitationOtherPlaceholder: "Type your answer…",
    elicitationOtherLabel: "Custom answer",
    submitButton: "Submit",
    stopButton: "Stop",
    queueLabel: "Sent when the reply ends",
    queueEdit: "Edit",
    queueRemove: "Remove",
    elicitationRecommended: "Recommended",
    elicitationSkip: "Skip",
    elicitationHide: "Hide for now",
    elicitationWaiting: "Waiting for your answer",
    elicitationYes: "Yes",
    elicitationNo: "No",
    elicitationAnswered: "Answered",
    elicitationAnswerLabel: "Your answer",
    approvalInstructionPlaceholder: "Or tell it what to do instead…",
    approvalAsk: "Allow {tool}?",
    approvalMayHaveRun: "It was allowed before the page closed, and may have run already.",
    approvalAskBy: "Allow {tool} for {agent}?",
    approvalWaiting: "Waiting",
    scrollToBottom: "Scroll to bottom",
    suggestionsLabel: "Suggested prompts",
    contextLabel: "Context window",
    contextSystem: "System prompt",
    contextTools: "Tools",
    contextSummary: "Summary",
    contextMessages: "Messages",
    contextOther: "Other",
    contextFree: "Free",
    contextTotal: "Total",
    contextReclaim: "Compacting now would free ~{n} tokens",
    contextCompactNow: "Compact now",
    checkpointCount: "{n} messages summarised for the model",
    checkpointCountOne: "1 message summarised for the model",
    checkpointLegacy: "Earlier messages were summarised",
    checkpointGroup: "Context summary",
    checkpointShow: "Show summary",
    checkpointHide: "Hide summary",
    checkpointRestore: "Restore",
    checkpointRestoreConfirm: "Send the original messages to the model again?",
    checkpointPending: "Summarising the context…",
    checkpointFailed: "Couldn’t summarise the context",
    toolRunning: "Running",
    toolQueued: "Queued",
    toolCompleted: "Done",
    toolRejected: "Denied",
    toolStopped: "Stopped",
    toolFailed: "Failed",
    toolInput: "Input",
    toolOutput: "Output",
    toolRejectedSaid: "You said: “{instruction}”",
    toolRefusedByPolicy: "Denied by policy",
    toolNotRunAfterRefusal: "Not run: an earlier call was denied",
    toolNotRunAfterFailure: "Not run: an earlier call failed",
    toolTimedOut: "Timed out",
    toolUnavailable: "Not available here",
    toolNoApprover: "No one could allow it",
    toolTurnLimit: "Turn limit reached",
    toolPageClosed: "Page closed mid-run; it may have finished",
    maxTurnsReached: "Paused after {n} steps. Write to go on.",
    turnsRepeating: "Paused: the last steps kept giving the same result. Write to go on.",
    sourcesCount: "{n} sources",
    sourcesOne: "1 source",
    sourcesCard: "Sources",
    sourcePrevious: "Previous source",
    sourceNext: "Next source",
    sourcePosition: "Source {i} of {n}",
    opensInNewTab: "(opens in a new tab)",
    imageLoad: "Load the image from {host}",
    imageLoadNamed: "Load the image “{alt}” from {host}",
    questionDeclined: "You declined to answer.",
    artifactNotCreated: "Not created",
    thoughtFor: "Thought for {duration}",
    thought: "Thought",
    turnWorking: "Working…",
    turnWorked: "Worked {duration}",
    turnUsed: "Used {tools}",
    turnTools: "one:{n} tool|other:{n} tools",
    feedbackReasonTitle: 'What went wrong?',
    feedbackReasonDismiss: 'Not now',
    triggersLoading: 'Loading…',
    triggersEmpty: 'No results',
    triggersError: 'This list could not be loaded',
    triggersRetry: 'Retry',
    triggersBack: 'Back',
    triggersCommandNew: 'Start a new conversation',
    triggersCommandStop: 'Stop the reply',
    triggersCommandRetry: 'Retry the last reply',
    triggersCommandCopy: 'Copy the last reply',
    triggersCommandCompact: 'Summarise the earlier messages',
    triggersCompactNothing: 'There is nothing to compact yet',
    triggersCompactBusy: 'Wait for the reply to finish',
    triggersCompactNoWindow: 'This model does not say how much it can read',
    triggersCompactFailed: 'The summary could not be written',
    triggersCommandModel: 'Change the model',
    triggersCommandApproval: 'Change the approval mode',
    approvalOptionsLabel: "Your decision",
    approvalArgsLabel: "Arguments",
    actionUpload: "Attach file",
    removeAttachment: "Remove {name}",
    messageFrom: "Message from {name}",
    selectSearchPlaceholder: "Search…",
    selectSearchLabel: "Search options",
    loading: "Loading…",
    download: "Download",
    openArtifact: "Open",
    closeArtifact: "Close",
    artifactVersion: "Version {n} of {total}",
    previousVersion: "Previous version",
    nextVersion: "Next version",
    modelContextWindow: "{n} context",
    previewPending: "Press Preview to run this artifact.",
    sandboxError: "The sandbox failed during generation.",
    sandboxErrorHint: "Common cause: the model produced invalid code (undefined variable, wrong argument type). Retry the request — the model may produce different code.",
    preview: "Preview",
    code: "Code",
    generating: "Generating…",
    rebuildingPreview: "Rebuilding preview…",
    typing: "Typing",
    responseCutOff: "Cut off at the model’s length limit.",
    responseInterrupted: 'This reply was interrupted.',
    continueReply: 'Continue',
    error: "Error",
    errorUnreachable: "The assistant can’t be reached right now. Try again in a moment.",
    errorTimeout: "The reply took too long. Try again in a moment.",
    errorRefused: "The assistant isn’t allowed to answer right now.",
    errorRateLimited: "Too many requests right now. Try again in a moment.",
    errorTooLong: "This conversation is too long for the model. Start a new one.",
    errorTooLarge: "This message is too large to send. Remove a file or send a shorter one.",
    errorFailed: "The assistant couldn’t answer. Try again in a moment.",
    errorNoAnswer: "The assistant couldn’t answer this request.",
    running: "Running…",
    run: "Run",
    file: "File",
    modelSelectorPlaceholder: "Select a model…",
    approvalModeLabel: "Approval mode",
    roleNameUser: "You",
    roleNameAssistant: "Assistant",
    yourMessage: "Your message",
    assistantResponse: "Assistant reply",
    messageActions: "Message actions",
    edit: "Edit message",
    editConfirm: "Send",
    editCancel: "Cancel",
    quoteSelection: "Quote",
    quoteAdded: "Quote added to your message",
    feedbackPositive: "Good reply",
    feedbackNegative: "Bad reply",
    previousResponse: "Previous reply",
    nextResponse: "Next reply",
    approveTool: "Allow",
    rejectTool: "Deny",
    messageInfo: "Details",
    newChat: "New Chat",
    loadingConversations: "Loading conversations",
    conversationSearchEmpty: "No conversation matches",
    conversationList: "Conversations",
    loadingConversation: "Loading the conversation",
    deleteConversation: "Delete",
    archiveConversation: "Archive",
    unarchiveConversation: "Unarchive",
    conversationActions: "Conversation actions",
    conversationRunning: "Answering",
    conversationWaiting: "Waiting for you",
    conversationQueued: "Queued",
    conversationUnread: "New reply",
    renameConversation: "Rename",
    conversationTitle: "Conversation title",
    pinConversation: "Pin",
    unpinConversation: "Unpin",
    moveConversation: "Move to…",
    moveConversationTo: "Move “{title}” to",
    removeFromGroup: "Remove from “{group}”",
    notifications: "Notifications",
    dismissNotification: "Dismiss",
    deleteConversationConfirm: "Delete “{title}”?",
    cancel: "Cancel",
    conversationGroupPinned: "Pinned",
    conversationGroupToday: "Today",
    conversationGroupYesterday: "Yesterday",
    conversationGroupWeek: "Previous 7 days",
    conversationGroupMonth: "Previous 30 days",
    scrollRailLabel: "Conversation outline",
    sidebarLabel: "Conversations",
    splitHandleLabel: "Resize the panes",
    viewsLabel: "Beside the chat",
    viewOpen: "Open a view",
    viewOpenIn: "Open in {view}",
    viewClose: "Close {view}",
    viewsEmpty: "What goes beside the chat?",
    viewsNew: "New: {view}",
    viewsInConversation: "In this conversation",
    viewsBack: "Back to the chat",
    browserAddress: "Address of the page",
    browserBack: "Back",
    browserForward: "Forward",
    browserReload: "Reload",
    browserOutside: "Open in a new tab",
    browserEmpty: "Type an address to open a page",
    launcherOpen: "Open the chat",
    launcherClose: "Close the chat",
    launcherHeading: "Chat",
    launcherMaximize: "Expand the chat",
    launcherRestore: "Shrink the chat",
    transcript: "Transcript"
};

/**
 * What the chat says for `key`: the locale's word, an empty one included, or English where it has none. For who draws
 * from a locale; `config.t(key)` takes an empty word for a missing one.
 */
export function wordOf(locale: Partial<AparteLocale>, key: keyof AparteLocale): string {
    return locale[key] ?? APARTE_DEFAULT_LOCALE[key]!;
}
