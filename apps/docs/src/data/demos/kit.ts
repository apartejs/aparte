/**
 * The Kit group's variants. Each family's hero is the example its own stylesheet carries in its
 * header — the markup the maintainer chose, read from the generated kit data — so a page and the
 * sheet never show two different examples. The variants below it are written here.
 * See ./types.ts for how a demo is read.
 */
import kit from '../../generated/api/kit.json';
import type { DemoEntry } from './types';

/**
 * Families whose sheet example is not their page's hero: the four with a page in the Layout group
 * (demos of their own), and the icon, whose page shows every glyph rather than the sheet's one.
 */
const NOT_FROM_SHEET = new Set(['app-shell', 'app-header', 'sidebar', 'split', 'icon']);

/** The glyphs core draws, as `<aparte-icon>` takes them. */
const GLYPHS = ['copy', 'check', 'send', 'loading', 'error', 'expand', 'collapse', 'terminal', 'paperclip', 'image', 'file', 'scrollDown', 'retry', 'edit', 'thumbUp', 'thumbDown', 'prevBranch', 'nextBranch', 'tool', 'close', 'stop', 'pause', 'info', 'archive', 'unarchive', 'download', 'more', 'pin', 'trash', 'menu', 'alertTriangle'];

const FROM_SHEETS: DemoEntry[] = (kit as { id: string; name: string; example: string }[])
    .filter((family) => family.example && !NOT_FROM_SHEET.has(family.id))
    .map((family) => ({ id: `kit-${family.id}`, title: family.name, html: family.example }));

export const KIT_DEMOS: DemoEntry[] = [
    ...FROM_SHEETS,

    // ── Whole screens, at the top of /kit/ ────────────────────────────────────
    {
        id: 'kit-screen-settings',
        title: 'Settings: fields, choices, switches',
        html: `<form class="aparte-card" style="max-width: 34rem; margin-inline: auto" onsubmit="return false">
  <div class="aparte-card__header">Assistant settings</div>
  <div class="aparte-card__body" style="display: grid; gap: var(--aparte-space-5)">
    <div>
      <label class="aparte-field-label" for="name">Name</label>
      <input id="name" class="aparte-field" value="Harbour desk" />
      <p class="aparte-field-hint">What people see above its replies.</p>
    </div>
    <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--aparte-space-4)">
      <span>Length of a reply</span>
      <div class="aparte-segmented" role="radiogroup" aria-label="Length of a reply">
        <label class="aparte-segmented__item"><input type="radio" name="length" value="short" /><span>Short</span></label>
        <label class="aparte-segmented__item"><input type="radio" name="length" value="medium" checked /><span>Medium</span></label>
        <label class="aparte-segmented__item"><input type="radio" name="length" value="long" /><span>Long</span></label>
      </div>
    </div>
    <fieldset class="aparte-fieldset">
      <legend class="aparte-field-label">Before it runs a tool</legend>
      <label class="aparte-field-choice aparte-field-choice--boxed aparte-field-choice--selected">
        <input type="radio" name="ask" class="aparte-radio" checked />
        <span class="aparte-field-choice__body">Ask me<span class="aparte-field-hint">Nothing runs until somebody says yes.</span></span>
      </label>
      <label class="aparte-field-choice aparte-field-choice--boxed">
        <input type="radio" name="ask" class="aparte-radio" />
        <span class="aparte-field-choice__body">Ask for writes only<span class="aparte-field-hint">It reads files and searches by itself.</span></span>
      </label>
    </fieldset>
    <label style="display: flex; justify-content: space-between; align-items: center">
      Keep conversations for 30 days
      <input type="checkbox" role="switch" class="aparte-switch" checked />
    </label>
  </div>
  <div class="aparte-card__footer" style="display: flex; justify-content: flex-end; gap: var(--aparte-space-2)">
    <button class="aparte-btn aparte-btn--ghost" type="button">Cancel</button>
    <button class="aparte-btn aparte-btn--primary aparte-btn--solid" type="submit">Save</button>
  </div>
</form>`,
    },
    {
        id: 'kit-screen-team',
        title: 'A team: avatars, badges, a quota',
        html: `<div class="aparte-card" style="max-width: 34rem; margin-inline: auto">
  <div class="aparte-card__header" style="display: flex; justify-content: space-between; align-items: center">
    Who answers when it cannot
    <span class="aparte-badge aparte-badge--success">3 online</span>
  </div>
  <div class="aparte-card__body" style="display: grid; gap: var(--aparte-space-4)">
    <div style="display: flex; align-items: center; gap: var(--aparte-space-3)">
      <span class="aparte-avatar">AN</span>
      <span style="flex: 1">Anna Novak<br /><span class="aparte-field-hint">Orders and returns</span></span>
      <span class="aparte-badge aparte-badge--success">Online</span>
    </div>
    <div style="display: flex; align-items: center; gap: var(--aparte-space-3)">
      <span class="aparte-avatar">KB</span>
      <span style="flex: 1">Karim Belaid<br /><span class="aparte-field-hint">Repairs</span></span>
      <span class="aparte-badge aparte-badge--warning">In a conversation</span>
    </div>
    <div style="display: flex; align-items: center; gap: var(--aparte-space-3)">
      <span class="aparte-avatar">LM</span>
      <span style="flex: 1">Lou Martin<br /><span class="aparte-field-hint">Invoices</span></span>
      <span class="aparte-badge">Back at 14:00</span>
    </div>
    <hr class="aparte-divider" />
    <div>
      <p style="display: flex; justify-content: space-between; margin: 0 0 var(--aparte-space-2)"><span>Replies this month</span><output class="aparte-output">1,240 of 2,000</output></p>
      <div class="aparte-progress" role="progressbar" aria-label="Replies this month" aria-valuenow="62" aria-valuemin="0" aria-valuemax="100" style="--aparte-progress-value: 62"><div class="aparte-progress__bar"></div></div>
    </div>
    <div class="aparte-alert aparte-alert--info" role="status">
      <span class="aparte-alert__icon"><aparte-icon name="info"></aparte-icon></span>
      <div class="aparte-alert__body"><p class="aparte-alert__message">At 2,000, the next questions go straight to the team.</p></div>
    </div>
  </div>
</div>`,
    },
    {
        id: 'kit-screen-document',
        title: 'A document: tabs, tags, a menu',
        html: `<div style="display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start; gap: var(--aparte-space-4)">
  <div class="aparte-card" style="flex: 1 1 20rem; max-width: 26rem">
    <div class="aparte-card__header">Return policy</div>
    <div class="aparte-card__body">
      <div class="aparte-tabs aparte-tabs--underline" role="tablist" aria-label="The document">
        <button class="aparte-tabs__tab" role="tab" type="button" id="doc-text" aria-controls="doc-text-panel" aria-selected="true" tabindex="0">Text</button>
        <button class="aparte-tabs__tab" role="tab" type="button" id="doc-uses" aria-controls="doc-uses-panel" aria-selected="false" tabindex="-1">Used in 12 replies</button>
      </div>
      <div class="aparte-tabs__panel" role="tabpanel" id="doc-text-panel" aria-labelledby="doc-text">
        <p>Thirty days to send an order back, in its original packaging. The refund leaves the day it arrives.</p>
        <p style="display: flex; flex-wrap: wrap; gap: var(--aparte-space-2); margin: 0">
          <span class="aparte-tag"><span class="aparte-tag__label">returns</span></span>
          <span class="aparte-tag"><span class="aparte-tag__label">refunds</span></span>
          <span class="aparte-tag"><span class="aparte-tag__label">orders</span></span>
        </p>
      </div>
      <div class="aparte-tabs__panel" role="tabpanel" id="doc-uses-panel" aria-labelledby="doc-uses" hidden>Where the assistant quoted it.</div>
    </div>
    <div class="aparte-card__footer">Edited yesterday by Anna. <kbd class="aparte-kbd">Ctrl</kbd> <kbd class="aparte-kbd">S</kbd> saves it.</div>
  </div>
  <div class="aparte-menu" role="menu" aria-label="The document" style="min-width: 13rem">
    <button class="aparte-menu__item" role="menuitem" type="button">Open in a pane</button>
    <button class="aparte-menu__item" role="menuitem" type="button">Copy a link</button>
    <button class="aparte-menu__item" role="menuitem" type="button">Download</button>
    <div class="aparte-menu__separator" role="separator"></div>
    <span class="aparte-menu__label">The assistant may</span>
    <button class="aparte-menu__item" role="menuitemradio" aria-checked="true" type="button">Quote it</button>
    <button class="aparte-menu__item" role="menuitemradio" aria-checked="false" type="button">Read it only</button>
  </div>
</div>`,
    },

    // ── Button ────────────────────────────────────────────────────────────────
    {
        id: 'kit-button-styles',
        title: 'Five styles, on any tone',
        html: `<!-- A style (solid, soft, outline, surface, ghost) and a tone (primary, neutral, danger…) combine freely. -->
<p>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid" type="button">Solid</button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--soft" type="button">Soft</button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--outline" type="button">Outline</button>
  <button class="aparte-btn aparte-btn--surface" type="button">Surface</button>
  <button class="aparte-btn aparte-btn--ghost" type="button">Ghost</button>
</p>
<p>
  <button class="aparte-btn aparte-btn--success aparte-btn--soft" type="button">Success</button>
  <button class="aparte-btn aparte-btn--warning aparte-btn--soft" type="button">Warning</button>
  <button class="aparte-btn aparte-btn--danger aparte-btn--soft" type="button">Danger</button>
  <button class="aparte-btn aparte-btn--info aparte-btn--soft" type="button">Info</button>
  <button class="aparte-btn aparte-btn--neutral aparte-btn--soft" type="button">Neutral</button>
</p>`,
    },
    {
        id: 'kit-button-sizes',
        title: 'Sizes and shapes',
        html: `<p>
  <button class="aparte-btn aparte-btn--surface aparte-btn--sm" type="button">Small</button>
  <button class="aparte-btn aparte-btn--surface" type="button">Medium</button>
  <button class="aparte-btn aparte-btn--surface aparte-btn--lg" type="button">Large</button>
  <button class="aparte-btn aparte-btn--surface aparte-btn--xl" type="button">Extra large</button>
</p>
<p>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--pill" type="button">Pill</button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--circle aparte-btn--icon" type="button" aria-label="Send"><aparte-icon name="send"></aparte-icon></button>
</p>
<button class="aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--block" type="button">Block, the full width</button>`,
    },
    {
        id: 'kit-button-busy',
        title: 'A busy button',
        html: `<!-- aria-busy marks the wait. The spinner takes the icon's size and the button's ink. -->
<p>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid" type="button" aria-busy="true">
    <span class="aparte-spinner" aria-hidden="true"></span>
    Loading…
  </button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--outline" type="button" aria-busy="true">
    <span class="aparte-spinner" aria-hidden="true"></span>
    Loading…
  </button>
  <!-- disabled as well, when a second click must do nothing. -->
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid" type="button" aria-busy="true" disabled>
    <span class="aparte-spinner" aria-hidden="true"></span>
    Loading…
  </button>
</p>
<p>
  <button class="aparte-btn aparte-btn--surface aparte-btn--sm" type="button" aria-busy="true">
    <span class="aparte-spinner" aria-hidden="true"></span>
    Small
  </button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--lg" type="button" aria-busy="true">
    <span class="aparte-spinner" aria-hidden="true"></span>
    Large
  </button>
  <button class="aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--circle aparte-btn--icon" type="button" aria-busy="true" aria-label="Sending">
    <span class="aparte-spinner" aria-hidden="true"></span>
  </button>
</p>`,
    },

    // ── Field ─────────────────────────────────────────────────────────────────
    {
        id: 'kit-field-states',
        title: 'Sizes, an error, a disabled field',
        html: `<!-- An error is aria-invalid on the field and a message it points to. -->
<label class="aparte-field-label" for="key">API key</label>
<input id="key" class="aparte-field" value="sk-..." aria-invalid="true" aria-describedby="key-error" />
<p class="aparte-field-error" id="key-error">This key was rejected by the provider.</p>

<div class="aparte-field-row">
  <input class="aparte-field aparte-field--sm" placeholder="Small" />
  <input class="aparte-field" placeholder="Medium" />
  <input class="aparte-field aparte-field--lg" placeholder="Large" />
</div>
<input class="aparte-field" placeholder="Disabled" disabled />`,
    },
    {
        id: 'kit-field-choices',
        title: 'Choices as cards',
        html: `<fieldset class="aparte-fieldset">
  <legend class="aparte-field-label">Where the key lives</legend>
  <label class="aparte-field-choice aparte-field-choice--boxed aparte-field-choice--selected">
    <input type="radio" name="where" class="aparte-radio" checked />
    <span class="aparte-field-choice__body">In the browser<span class="aparte-field-hint">For prototypes and local models.</span></span>
  </label>
  <label class="aparte-field-choice aparte-field-choice--boxed">
    <input type="radio" name="where" class="aparte-radio" />
    <span class="aparte-field-choice__body">On your server<span class="aparte-field-hint">For production.</span></span>
  </label>
</fieldset>`,
    },

    // ── Select ────────────────────────────────────────────────────────────────
    {
        id: 'select',
        title: 'A select',
        html: `<aparte-select placeholder="Pick a format" value="md" style="max-width: 16rem">
  <aparte-option value="md">Markdown</aparte-option>
  <aparte-option value="pdf">PDF</aparte-option>
  <aparte-option value="html">Web page</aparte-option>
</aparte-select>`,
    },
    {
        id: 'select-grouped',
        title: 'Groups and a search field',
        html: `<!-- searchable adds a filter field; an optgroup labels a band of options. -->
<aparte-select placeholder="Pick a model" searchable style="max-width: 16rem">
  <aparte-optgroup label="Cloud">
    <aparte-option value="large">Large</aparte-option>
    <aparte-option value="fast">Fast</aparte-option>
  </aparte-optgroup>
  <aparte-optgroup label="In the browser">
    <aparte-option value="small">Small, offline</aparte-option>
    <aparte-option value="tiny" disabled>Tiny (not downloaded)</aparte-option>
  </aparte-optgroup>
</aparte-select>`,
    },

    // ── Icon ──────────────────────────────────────────────────────────────────
    {
        id: 'icon-set',
        title: 'Every glyph core draws',
        html: `<!-- Each tile is <aparte-icon name="…">. -->
<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr)); gap: var(--aparte-space-3)">
${GLYPHS.map((name) => `  <span class="aparte-tag"><aparte-icon name="${name}"></aparte-icon><span class="aparte-tag__label">${name}</span></span>`).join('\n')}
</div>`,
    },

    // ── Spinner ───────────────────────────────────────────────────────────────
    {
        id: 'progress-spinner',
        title: 'A spinner that can show progress',
        html: `<!-- Without value it spins; with one, the ring fills to it. --aparte-spinner-size sets its size. -->
<div style="display: flex; gap: var(--aparte-space-6); --aparte-spinner-size: 2rem">
  <aparte-progress-spinner aria-label="Loading"></aparte-progress-spinner>
  <aparte-progress-spinner value="25" aria-label="Downloading the model"></aparte-progress-spinner>
  <aparte-progress-spinner value="62" aria-label="Downloading the model"></aparte-progress-spinner>
  <aparte-progress-spinner value="100" aria-label="Downloaded"></aparte-progress-spinner>
</div>`,
    },

    // ── Mark ──────────────────────────────────────────────────────────────────
    {
        id: 'kit-mark',
        title: 'The tint of a settled choice',
        html: `<!-- The tint core puts on a chosen option, the active conversation, an answered question,
     on an element of yours. One class, one intent per outcome. -->
<p>
  <span class="aparte-tag aparte-mark">Chosen</span>
  <span class="aparte-tag aparte-mark aparte-mark--success">Allowed: write_file</span>
  <span class="aparte-tag aparte-mark aparte-mark--danger">Denied: delete_file</span>
  <span class="aparte-tag aparte-mark aparte-mark--neutral">The conversation you are in</span>
  <span class="aparte-tag aparte-mark aparte-mark--quiet">Declined: ask_user</span>
</p>
<!-- The start-edge bar is off by default; a theme puts it back with one variable. -->
<p style="--aparte-mark-bar: 3px">
  <span class="aparte-tag aparte-mark">Chosen</span>
  <span class="aparte-tag aparte-mark aparte-mark--success">Allowed: write_file</span>
</p>`,
    },
];
