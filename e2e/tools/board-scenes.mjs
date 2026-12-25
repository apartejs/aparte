/*
 * board-scenes.mjs — what `board.mjs` photographs, by group: a page of the built site, what a person
 * did on it, and the part of it to look at. `url` is a demo's name, or a route when it starts with `/`.
 */
const EDITOR = '.aparte-ci-editor';
const SHELL = '.aparte-composer-shell';
const BUBBLE = 'aparte-chat-bubble';
const CHAT = '/templates/assistant/';
const AGENT = '/templates/agent-workshop/';
const LONG = 'Compare the four regions and tell me which one to invest in.';

const write = (text) => async (page) => { await page.locator(EDITOR).first().click(); await page.keyboard.type(text); };
const click = (selector, n = 0) => async (page) => { await page.locator(selector).nth(n).click({ timeout: 6000 }); await page.waitForTimeout(450); };
const press = (name, role = 'button') => async (page) => { await page.getByRole(role, { name }).first().click({ timeout: 6000 }); };
const attach = async (page) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.locator('aparte-composer-add-attachment button').first().click()]);
    await chooser.setFiles([
        { name: 'quarterly sales report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
        { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# notes') },
    ]);
    await page.waitForTimeout(400);
    await write(LONG)(page);
};
const approve = async (page) => { await press('Fix issue #42')(page); await page.waitForSelector('.aparte-approval-panel', { timeout: 40_000 }); };
/** The same scene on a desk and on a phone. */
const both = (scene) => [{ ...scene }, { ...scene, id: `${scene.id}-375`, w: 375, h: 812 }];
const page = (id, url, more = {}) => ({ id, url, w: 1440, h: 900, wait: 2500, ...more });
const demo = (url, more = {}) => ({ id: url, url, w: 760, h: 700, ...more });

export const GROUPS = {
    foundations: [
        demo('kit-button'), demo('kit-button-styles'), demo('kit-button-sizes'), demo('kit-field'), demo('kit-field-states'), demo('kit-menu'), demo('icon-set'),
        demo('app-header'), demo('kit-tabs'), demo('kit-accordion'), ...both(page('assistant', CHAT)), page('agent', AGENT),
    ],
    composer: [
        ...both(page('box-empty', CHAT, { clip: SHELL })), ...both(page('box-written', CHAT, { clip: SHELL, act: write(LONG) })), ...both(page('box-files', CHAT, { clip: SHELL, act: attach })),
        page('box-stop', CHAT, { clip: SHELL, act: async (p) => { await write(LONG)(p); await p.keyboard.press('Enter'); await p.waitForTimeout(900); } }),
        demo('composer', { clip: SHELL }), demo('composer-toolbar', { clip: SHELL }), demo('suggestions'), page('box-model', CHAT, { act: click(`${SHELL} .aparte-select-trigger`), clip: [SHELL, '.aparte-select-dropdown'] }),
        ...both(page('welcome', AGENT)), ...both(page('welcome-shop', '/templates/shopping-assistant/', { act: press(/^Ask /) })),
    ],
    message: [
        ...both(page('talk', CHAT)), demo('response', { clip: BUBBLE }), demo('code-block', { clip: BUBBLE }), demo('message-actions', { clip: BUBBLE }), demo('citations', { clip: BUBBLE }),
        demo('citations', { id: 'citation-card', clip: [BUBBLE, '.aparte-citation-card'], act: click('.aparte-citation') }), demo('citations', { id: 'sources', clip: BUBBLE, act: click('.aparte-sources__summary') }),
        demo('error', { clip: BUBBLE }), demo('compaction-notice'), demo('message-avatars', { clip: BUBBLE }),
        demo('message-actions', { id: 'editing', clip: BUBBLE, act: async (p) => { await p.locator(BUBBLE).first().hover(); await p.locator('[data-action="edit"]').first().click({ force: true }); } }),
    ],
    steps: [
        ...both(page('agent-steps', AGENT, { clip: 'aparte-chat-viewport', act: approve })), demo('thinking', { clip: BUBBLE }), demo('thinking-open', { clip: BUBBLE }), demo('tool-statuses', { clip: BUBBLE }), demo('tool-open', { clip: BUBBLE }),
        demo('tool-summary', { clip: BUBBLE }), demo('subagents', { clip: BUBBLE }), demo('diff'), demo('diff-tool', { clip: BUBBLE }), demo('terminal'), demo('terminal-tool', { clip: 'aparte-chat-viewport' }), demo('artifact', { clip: BUBBLE }), demo('artifact-panel'), demo('waiting', { clip: BUBBLE }), demo('status-line'),
    ],
    questions: [
        ...both(page('agent-approval', AGENT, { clip: SHELL, act: approve })), ...both(demo('approval', { clip: SHELL })), ...both(demo('approval-scoped', { clip: SHELL })), ...both(demo('question', { clip: SHELL })), ...both(demo('question-form', { clip: SHELL })),
        demo('question-receipt', { clip: BUBBLE }),
    ],
    shell: [
        ...both(page('shell', CHAT)), page('list-hovered', CHAT, { clip: 'aparte-sidebar', act: async (p) => p.locator('.aparte-conv-item').nth(1).hover() }),
        page('list-menu', CHAT, { clip: ['aparte-sidebar', '.aparte-conv-menu'], act: async (p) => { await p.locator('.aparte-conv-item').nth(0).hover(); await p.locator('.aparte-conv-item__more').nth(0).click(); } }),
        demo('launcher', { clip: '.aparte-launcher__button', pad: 40 }), page('launcher-open', '/templates/support-widget/', { clip: 'aparte-launcher', pad: 24 }), demo('context', { pad: 24 }), demo('scroll-rail'), demo('layout-split'),
        page('research', '/templates/research-assistant/'), { ...page('drawer', CHAT, { act: click('.aparte-app-header__toggle') }), w: 375, h: 812 },
    ],
    kit: ['kit-alert', 'kit-avatar', 'kit-badge', 'kit-card', 'kit-dialog', 'kit-divider', 'kit-field-choices', 'kit-kbd', 'kit-mark', 'kit-popover', 'kit-progress', 'kit-segmented', 'kit-skeleton', 'kit-spinner', 'kit-tag', 'kit-thumbnail', 'kit-tooltip', 'select'].map((name) => demo(name)),
    charts: ['chart-chartjs', 'chart-echarts', 'chart-echarts-more', 'diagram-streaming'].map((name) => demo(name, { wait: 3500, h: 900 })),
    cards: ['link', 'media', 'items', 'order', 'place', 'plan', 'product', 'score', 'stats', 'stock', 'weather'].map((name) => demo(`card-${name}`, { wait: 2000, h: 1000 })),
    site: [page('home', '/'), page('components', '/components/'), page('component', '/components/composer/'), page('guide', '/guides/theming/'), page('products', '/products/'), ...both(page('kit-page', '/kit/'))],
};
