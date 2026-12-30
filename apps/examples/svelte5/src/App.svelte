<script lang="ts">
  /**
   * The chat site, in Svelte 5: the same page as the vanilla, React and Svelte 4
   * examples — the sidebar with the conversation list, the header, the chat, the
   * settings dialog — over the library's own conversation chain.
   *
   * Svelte 5 throughout: `$props`/`$state`/`$effect`, `onclick` instead of `on:click` on
   * native elements, and the chat from `@aparte/svelte/runes` — snippets for its empty
   * state and its toolbar, `bind:this` for the two calls this page makes. No store and no
   * wiring: the conversation controller inside the chat does the rest. Its Svelte 4 twin
   * keeps the Svelte-4-syntax component from the package root.
   *
   * The sidebar, the list and the header are core's elements and recipes, used as
   * they are; the chat is `<AparteChat>`, whose host runs the conversation controller
   * (it hears the list's select, creates a conversation on the first message, fetches
   * one on demand and shows the wait). What this component adds: feed the list from
   * the manager, forward the list's intents, and hand the header's controls to the
   * shared helpers.
   */
  import { onMount } from 'svelte';
  import { AparteChat, type AparteChatImperativeApi } from '@aparte/svelte/runes';
  import type { AparteConversationList, AparteConversationListItem, AparteLinkClickEventDetail } from '@aparte/core';
  import { mountModelSelector } from '../../_shared/site-setup';
  import { routeLink } from '../../_shared/links';
  import {
    WELCOME_SUGGESTIONS,
    createSiteManager,
    documentTitleFor,
    drawSearchIcon,
    listItemsOf,
    wireSettingsDialog,
    wireThemeToggle,
  } from '../../_shared/site-shell';
  import { FRAMEWORK_CARD } from '../../_shared/framework-card';
  import FrameworkWeatherCard from './FrameworkWeatherCard.svelte';

  let { scenarioMode }: { scenarioMode: boolean } = $props();

  const SUGGESTIONS_JSON = JSON.stringify(WELCOME_SUGGESTIONS);

  /**
   * The starters, set on every mount of the element. It lives in the `empty-state` slot,
   * which the wrapper removes when a thread has messages and renders again when it is
   * cleared — so an element configured once, at the page's mount, came back from a new
   * chat with no starters at all. An action runs on each element Svelte creates.
   *
   * `suggestions` must reach the element as an ATTRIBUTE (its JSON form): Svelte would
   * otherwise hand the raw string to the element's `suggestions` PROPERTY, whose setter
   * expects the parsed array. `empty-only` is set the same way rather than as a bare
   * template attribute, which svelte-check types as a literal `''`.
   */
  function starters(node: HTMLElement) {
    node.setAttribute('suggestions', SUGGESTIONS_JSON);
    node.setAttribute('empty-only', '');
  }

  let comp = $state<AparteChatImperativeApi>();

  let listEl: AparteConversationList | null = $state(null);
  let dialogEl: HTMLDialogElement | null = $state(null);
  let themeEl: HTMLButtonElement | null = $state(null);
  let searchIconEl: HTMLSpanElement | null = $state(null);
  let modelSlotEl: HTMLDivElement | null = $state(null);

  let items = $state<AparteConversationListItem[]>([]);
  let activeId = $state<string | null>(null);
  let listLoading = $state(true);

  // `conversations` and `loading` have no plain-string attribute form (an array, and
  // a boolean with no HTML-boolean equivalent svelte-check will accept on a custom
  // element) — set as PROPERTIES, imperatively, the same way the React example does
  // through a ref effect.
  $effect(() => {
    if (!listEl) return;
    listEl.conversations = items;
    listEl.loading = listLoading;
  });

  // `?view=overlay` (this example's name) or `?layout=page` (the vanilla example's)
  // — the overlay-composer anatomy.
  const params = new URLSearchParams(window.location.search);
  const overlay = params.get('view') === 'overlay' || params.get('layout') === 'page';
  // `?controlled-conversation`: the conversation persistence guide's recipe — the open
  // conversation kept in this component's state and handed back to the chat, following the
  // list's selections too. The browser test of the recipe turns it on.
  const controlled = params.has('controlled-conversation');
  let conversationId = $state<string | null>(null);
  onMount(() => {
    if (!controlled) return;
    const follow = (e: WindowEventMap['aparte-conversation-select']) => { conversationId = e.detail.id; };
    window.addEventListener('aparte-conversation-select', follow);
    return () => window.removeEventListener('aparte-conversation-select', follow);
  });

  // The site's wiring, once: the manager registered for every element on the page,
  // the list fed from it, the header's controls.
  onMount(() => {
    const manager = createSiteManager();
    const unsubscribe = manager.subscribe(() => {
      items = listItemsOf(manager);
      activeId = manager.active?.id ?? null;
      document.title = documentTitleFor(manager);
    });
    // The row menu's writes need no listener: `manage` on the element lets the list
    // carry them out on the manager `createSiteManager()` registered. Select is not one
    // of them — the chat's controller hears `aparte-conversation-select` on the window
    // and loads the conversation.
    wireThemeToggle(themeEl);
    drawSearchIcon(searchIconEl);
    wireSettingsDialog(dialogEl);
    // The model selector, only with a local server, in the header where the
    // product keeps its picker.
    if (!scenarioMode) mountModelSelector(modelSlotEl, document.querySelector('aparte-composer-toolbar'));
    // The list says it is on its way until the adapter's first answer. A rejecting
    // `loadMeta` must still clear the wait — the library has no error state for it,
    // so a `console.warn` is what tells the developer their adapter failed instead
    // of leaving the skeleton up forever.
    void manager.init()
      .then(() => { listLoading = false; })
      .catch((err: unknown) => {
        listLoading = false;
        console.warn('[chat-site] failed to load conversations', err);
      });
    comp?.focusInput();
    return () => { unsubscribe(); };
  });

  function newChat() {
    if (controlled) conversationId = null;
    void comp?.setConversationId(null);
    comp?.focusInput();
  }

  // A link the model wrote, before the browser follows it: under `?links=route` a same-site
  // one is the app's to open (the shared `routeLink`), so the event is cancelled; another site
  // keeps its new tab.
  function onLinkClick(detail: AparteLinkClickEventDetail, event: CustomEvent<AparteLinkClickEventDetail>) {
    if (routeLink(detail.href)) event.preventDefault();
  }
</script>

<div class="aparte-app-shell" id="chat-view">
  <aparte-sidebar>
    <div class="aparte-sidebar__header">
      <span class="aparte-sidebar__brand">(aparté)</span>
      <button class="aparte-btn aparte-btn--icon aparte-btn--sm" type="button" aria-label="Toggle the sidebar" data-aparte-sidebar-toggle>
        <aparte-icon name="menu"></aparte-icon>
      </button>
    </div>
    <div class="site-rows">
      <button class="site-row" type="button" id="new-chat" onclick={newChat}>
        <aparte-icon name="edit"></aparte-icon>
        <span>New chat</span>
      </button>
      <label class="site-row site-row--search">
        <span class="site-row__icon" bind:this={searchIconEl} aria-hidden="true"></span>
        <!-- `data-aparte-sidebar-search`: the sidebar filters the list itself. -->
        <input class="site-search" type="search" placeholder="Search chats" aria-label="Search chats" data-aparte-sidebar-search />
      </label>
    </div>
    <div class="aparte-sidebar__body">
      <aparte-conversation-list bind:this={listEl} manage="" active-id={activeId ?? undefined}></aparte-conversation-list>
    </div>
    <div class="aparte-sidebar__footer">
      <span class="aparte-avatar aparte-avatar--sm" aria-hidden="true">P</span>
      <span class="who">Paul</span>
    </div>
  </aparte-sidebar>

  <header class="aparte-app-header">
    <!-- `data-aparte-sidebar-toggle`: the sidebar listens for it on its own. -->
    <button class="aparte-btn aparte-btn--icon aparte-app-header__toggle" type="button" aria-label="Toggle the sidebar" data-aparte-sidebar-toggle>
      <aparte-icon name="menu"></aparte-icon>
    </button>
    <!-- The product's header names the MODEL, not the conversation: the picker on the
         start edge, the actions on the end edge. The conversation's name lives in the
         sidebar's active row and in the document title. -->
    <div class="site-model" id="model-slot" bind:this={modelSlotEl}><span class="site-model__name">ChatClone</span></div>
    <div class="aparte-app-header__actions">
      <button class="aparte-btn aparte-btn--icon aparte-btn--sm" type="button" id="theme-toggle" bind:this={themeEl} aria-label="Switch to the light theme"></button>
      <button class="aparte-btn aparte-btn--ghost aparte-btn--sm" type="button" data-aparte-dialog-open="settings">Settings</button>
    </div>
  </header>

  <main class="aparte-app-shell__main">
    {#if FRAMEWORK_CARD}<FrameworkWeatherCard />{/if}
    <AparteChat bind:this={comp} conversationId={controlled ? conversationId : null} onconversationCreated={(id) => { if (controlled) conversationId = id; }} centerWhenEmpty overlayComposer={overlay} attachments placeholder="Ask ChatClone" onlinkClick={onLinkClick}>
      {#snippet emptyState()}
        <div class="welcome" id="welcome">
          <div class="welcome__body">
            <h2>Where should we begin?</h2>
            <!-- The starters go through the composer's own submit(), so every gate it
                 has (disabled, streaming, model not selected yet) applies to a click
                 too. Each one matches a scripted scenario. -->
            <aparte-suggestions use:starters></aparte-suggestions>
          </div>
        </div>
      {/snippet}
      <!-- The toolbar row under the composer: the approval switch, the microphone at its
           end, and the model selector too under `?selector=toolbar`. -->
      {#snippet toolbar()}
        <aparte-approval-mode></aparte-approval-mode>
        <aparte-dictation style="margin-inline-start: auto"></aparte-dictation>
      {/snippet}
    </AparteChat>
  </main>
</div>

<!-- The settings a consumer changes first, in the kit's dialog: a native <dialog>
     wearing the recipe, opened by the header button through data-aparte-dialog-open
     (core installs the triggers). The fields are read and written by the shared
     wiring, not by Svelte state: what they hold is the page's stored settings. -->
<dialog class="aparte-dialog aparte-dialog--lg" id="settings" aria-labelledby="settings-title" bind:this={dialogEl}>
  <div class="aparte-dialog__header">
    <h2 class="aparte-dialog__title" id="settings-title">Settings</h2>
    <button class="aparte-btn aparte-btn--icon aparte-btn--sm aparte-dialog__close" type="button" aria-label="Close" data-aparte-dialog-close>
      <aparte-icon name="close"></aparte-icon>
    </button>
  </div>
  <div class="aparte-dialog__body settings-body">
    <fieldset class="settings-group">
      <legend class="aparte-field-label">Model</legend>
      <label class="aparte-field-choice">
        <input type="radio" class="aparte-radio" name="model-source" value="scripted" id="model-source-scripted" />
        <span class="aparte-field-choice__body">Scripted model — no server, no key, the same replies every time</span>
      </label>
      <label class="aparte-field-choice">
        <input type="radio" class="aparte-radio" name="model-source" value="local" id="model-source-local" />
        <span class="aparte-field-choice__body">Local server — Ollama or LM Studio, reached with the two fields below</span>
      </label>
      <p class="aparte-field-hint">
        The scripted model is <code>@aparte/provider-scenario</code>; the local one is
        <code>@aparte/provider-openai-compat</code> with its Ollama and LM Studio presets.
        <code>?scenario</code> and <code>?local</code> in the URL override this choice.
      </p>
    </fieldset>

    <div class="settings-group">
      <label class="aparte-field-label" for="system-prompt">System prompt</label>
      <textarea id="system-prompt" aria-describedby="system-prompt-hint" class="aparte-field settings-textarea" rows="5" spellcheck="false" placeholder="Leave empty to send no system turn."></textarea>
      <p class="aparte-field-hint" id="system-prompt-hint">
        Sent as the <code>system</code> turn. Supports <code>{'{{key}}'}</code> placeholders — resolve
        them with <code>setSystemPromptVarsProvider()</code>.
      </p>
    </div>

    <div class="settings-group">
      <label class="aparte-field-label" for="endpoint">Endpoint</label>
      <input id="endpoint" aria-describedby="endpoint-hint" class="aparte-field" type="url" autocomplete="off" spellcheck="false" placeholder="Empty = the selected provider's own default" />
      <p class="aparte-field-hint" id="endpoint-hint">
        Any OpenAI-compatible base URL — LM Studio, Ollama, vLLM, llama.cpp, a hosted API.
        Reaches the provider through the key resolver as <code>{'{ endpoint }'}</code>, which is the
        only runtime channel for it.
      </p>
    </div>

    <div class="settings-group">
      <label class="aparte-field-label" for="token">Token</label>
      <input id="token" aria-describedby="token-hint" class="aparte-field" type="password" autocomplete="off" spellcheck="false" placeholder="Empty is correct for a local server" />
      <p class="aparte-field-hint" id="token-hint">
        Stays in this browser — it is sent straight to the endpoint above, which is what BYOK
        means. For a key that must not reach the browser, use <code>AparteBackendTransport</code>
        instead.
      </p>
    </div>
  </div>
  <div class="aparte-dialog__footer">
    <button class="aparte-btn aparte-btn--ghost" type="button" id="settings-reset">Reset to defaults</button>
    <button class="aparte-btn aparte-btn--primary aparte-btn--solid" type="button" data-aparte-dialog-close>Done</button>
  </div>
</dialog>
