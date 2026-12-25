/**
 * The approval gate, end to end, in a browser: a tool that must be approved, the four
 * modes, and what the model is told when a call does not run.
 *
 * Every piece of this chain existed and none of it had ever run together on a page.
 * Core owns the mechanism (a policy on the config, the gate in the loop, the panel at
 * the composer, the refusal appended as a `tool` message); `@aparte/plugin-approval`
 * owns the mode and the classification; the app owns the tool NAMES. The unit suites
 * cover each piece against a stub of the next one — which is exactly the shape that
 * cannot see a mode switching nothing, a panel that never opens, or a refusal the model
 * reads as a result.
 *
 * It runs on the SCRIPTED model (`?scenario`, no network mock): the examples' scenario
 * answers "the weather" with one gated call and "ship it" with a four-tool chain, so a
 * decision taken mid-chain — approve, refuse, refuse by policy — is observable without
 * inventing a wire fixture for it.
 */

import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';
import { gatedViolations } from '../helpers/axe.js';

/** The panel core builds for an approval — the elicitation panel, in its approval shape. */
const PANEL = '.aparte-elic-panel.aparte-approval-panel';
/** The two options: `--affirm` / `--deny` name the MEANING, which is what to select on. */
const APPROVE = '.aparte-approval-option--affirm';
const REJECT = '.aparte-approval-option--deny';
/** What is being approved: the call's arguments, under the question. */
const ARGS = '.aparte-approval-args';
/** One row per tool call in the transcript; `data-status` is where it got to. */
const TOOL_ROW = '.aparte-segment-tool-call';
const rows = (chat: ChatPage, status?: string) =>
    chat.lastReply.locator(status ? `${TOOL_ROW}[data-status="${status}"]` : TOOL_ROW);

/** The scripted site, on its scripted model. `ask` is the mode it starts in. */
async function openSite(page: Page): Promise<ChatPage> {
    const chat = new ChatPage(page);
    await page.goto('/?scenario');
    await expect(chat.approvalMode.locator('aparte-select')).toBeVisible();
    return chat;
}

test('a gated call asks before it runs, and Approve lets it through', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = await openSite(page);

    await chat.send('what is the weather?');

    const panel = page.locator(PANEL);
    await expect(panel).toBeVisible();
    // The call as its row names it: the site's label for the tool and what it targets
    // (`registerToolDisplay`) — the identifier the model called stays on the row.
    await expect(panel).toContainText('Allow Weather Lille?');
    await expect(rows(chat, 'awaiting-approval')).toHaveAttribute('data-tool-name', 'get_weather');
    // And the ARGUMENTS, which are the whole of what a person approves. They used to sit
    // in the transcript row behind a closed disclosure while the panel asked "Run this?".
    await expect(panel.locator(ARGS)).toContainText('Lille');
    // The transcript says the same thing, on the row for that call.
    await expect(rows(chat, 'awaiting-approval')).toHaveCount(1);

    await panel.locator(APPROVE).click();

    await expect(panel).toHaveCount(0);
    await expect(rows(chat, 'resolved')).toHaveCount(1);
    // The handler ran and the model answered on its result: the round trip, not just the
    // panel closing.
    await expect(chat.lastReply).toContainText('Cloudy');
    expect(errors, 'no uncaught page errors').toEqual([]);
});

test('an open card is all the composer shows, and the toolbar comes back with the answer', async ({ page }) => {
    const chat = await openSite(page);
    // PRECONDITION: the row is really there, or the assertion below is true for free.
    await expect(chat.composerToolbar).toBeVisible();

    await chat.send('what is the weather?');
    const panel = page.locator(PANEL);
    await expect(panel).toBeVisible();

    // The approval switch lives in this row. Turned to Plan under an open card, it said
    // no writes while the card's Approve still ran one.
    await expect(chat.composerToolbar).toBeHidden();
    await expect(chat.approvalMode).toBeHidden();

    await panel.locator(APPROVE).click();
    await expect(panel).toHaveCount(0);
    await expect(chat.composerToolbar).toBeVisible();
});

test('a toolbar holding the send button stays while a card is open', async ({ page }) => {
    const chat = await openSite(page);
    // A layout of your own may put the button in this row, and a panel with a written
    // answer submits through it: hiding the row would leave that answer with no way out.
    await page.evaluate(() => {
        document.querySelector('aparte-composer-toolbar')!.append(document.querySelector('aparte-composer-send')!);
    });

    await chat.send('what is the weather?');
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(chat.composerToolbar).toBeVisible();
});

test('a toolbar holding the panel itself stays while a card is open', async ({ page }) => {
    const chat = await openSite(page);
    // A hidden host would hide the question, and the turn would wait for ever.
    await page.evaluate(() => document.querySelector('aparte-composer-toolbar')!.setAttribute('data-aparte-panel-host', ''));

    await chat.send('what is the weather?');
    await expect(page.locator(PANEL)).toBeVisible();
});

test('Reject stops the call, and the model answers the refusal', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = await openSite(page);

    await chat.send('what is the weather?');
    const panel = page.locator(PANEL);
    await expect(panel).toBeVisible();
    await panel.locator(REJECT).click();

    await expect(panel).toHaveCount(0);
    await expect(rows(chat, 'rejected')).toHaveCount(1);
    // A refusal hands the model a TURN to read it in — this sentence is the scripted
    // model's answer to the `tool` message the loop appended, not a canned UI string.
    await expect(chat.lastReply).toContainText('I have not run it');
    // And the handler never ran: nothing in the bubble came from the tool.
    await expect(chat.lastReply).not.toContainText('Cloudy');
    expect(errors, 'no uncaught page errors').toEqual([]);
});

test('auto never asks', async ({ page }) => {
    const chat = await openSite(page);
    await chat.setApprovalMode('auto');

    await chat.sendAndSettle('what is the weather?', { expect: 'Cloudy' });

    // `auto` is auto: an UNCLASSIFIED tool with its own `needsApproval` goes through too,
    // which is the one cell of the table a classification cannot express.
    await expect(page.locator(PANEL)).toHaveCount(0);
    await expect(rows(chat, 'resolved')).toHaveCount(1);
});

test('plan runs the reads and refuses the write, without asking anyone', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = await openSite(page);
    await chat.setApprovalMode('plan');

    await chat.send('ship it');

    // Two reads run — `search_docs` and `read_file` are classified `read`, and plan mode
    // allows a read. The write is refused on the spot.
    await expect(rows(chat, 'resolved')).toHaveCount(2);
    await expect(rows(chat, 'rejected')).toHaveCount(1);
    // A `deny` is a decision already made, so nobody is asked: announcing a pause for it
    // would paint `awaiting-approval` on a row nobody will ever answer.
    await expect(page.locator(PANEL)).toHaveCount(0);
    // The person reads who refused — "Refused by policy" — and not the policy's sentence,
    // which is written to the MODEL ("Describe what you would do instead…") and reaches
    // it verbatim (unit-tested in core's approval-policy suite).
    await expect(rows(chat, 'rejected').locator('.aparte-tool-note')).toHaveText('Refused by policy');
    await expect(chat.lastReply).not.toContainText('Plan mode:');
    await expect(chat.lastReply).toContainText('I have not run it');
    // The rest of the turn is skipped: refusing one call cannot license the ones after it.
    await expect(rows(chat)).toHaveCount(3);
    expect(errors, 'no uncaught page errors').toEqual([]);
});

test('a four-tool turn runs end to end under auto', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = await openSite(page);
    await chat.setApprovalMode('auto');

    await chat.sendAndSettle('ship it', { expect: 'Checklist done' });

    // THE measurement: four consecutive tool rows in one bubble. Nothing in this
    // repository could produce a multi-tool turn before the scripted chain, so the
    // question CLAUDE.md defers ("do consecutive calls make a transcript unreadable?")
    // had no page to be asked on. Four quiet rows, one per call.
    await expect(rows(chat)).toHaveCount(4);
    await expect(rows(chat, 'resolved')).toHaveCount(4);
    expect(errors, 'no uncaught page errors').toEqual([]);
});

test('an open approval panel has no critical/serious axe violations', async ({ page }) => {
    // The a11y suite scans the idle chat, a streamed exchange and an open dropdown. This
    // panel is the highest-stakes control in the library — the one whose whole purpose is
    // to stop a model doing something — and it was never in a scan.
    const chat = await openSite(page);
    await chat.send('what is the weather?');
    await expect(page.locator(PANEL)).toBeVisible();

    const violations = await gatedViolations(page);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
});

test('in a short window, the arguments keep their height: the panel body scrolls instead', async ({ page }) => {
    // 560px tall, three options: the panel is capped at half the viewport, and its parts
    // used to be its direct flex children — the arguments, the one shrinkable block, fell
    // to 13px of a 30px content. The thing being approved disappeared first.
    await page.setViewportSize({ width: 900, height: 560 });
    const chat = await openSite(page);
    await chat.send('what is the weather?');
    const panel = page.locator(PANEL);
    await expect(panel.locator(ARGS)).toContainText('Lille');
    const args = await panel.locator(ARGS).evaluate((pre) => ({ shown: pre.clientHeight, content: pre.scrollHeight }));
    expect(args.shown, `arguments shown ${args.shown}px of ${args.content}px`).toBeGreaterThanOrEqual(Math.min(args.content, 100) - 1);
});

test('an approval can be put aside to read the transcript, and brought back to answer', async ({ page }) => {
    const chat = await openSite(page);
    await chat.send('what is the weather?');
    const panel = page.locator(PANEL);
    await expect(panel).toBeVisible();
    const open = (await panel.boundingBox())!.height;

    await panel.locator('.aparte-elic-hide').click();
    const bar = panel.locator('.aparte-elic-reveal').getByRole('button');
    await expect(bar).toBeVisible();
    await expect(bar).toBeFocused();
    await expect(panel.locator(APPROVE)).toBeHidden();
    const aside = (await panel.boundingBox())!.height;
    expect(aside, `one line (${aside}px) where the panel was ${open}px`).toBeLessThan(Math.min(open, 64));
    // Still waiting: the row says so, and nothing ran.
    await expect(rows(chat, 'awaiting-approval')).toHaveCount(1);

    await bar.click();
    await expect(panel.locator(APPROVE)).toBeVisible();
    await panel.locator(APPROVE).click();
    await expect(rows(chat, 'resolved')).toHaveCount(1);
});

test('a yes for the conversation is given once there, and asked again in another', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/?scenario&remember');
    await expect(chat.approvalMode.locator('aparte-select')).toBeVisible();
    const panel = page.locator(PANEL), options = panel.locator('.aparte-approval-option').getByRole('button');

    await chat.send('ship it');
    await expect(options).toHaveCount(3);
    for (const [i, name] of ['Approve', 'Allow in this conversation', 'Reject'].entries()) await expect(options.nth(i)).toHaveAccessibleName(name);
    await expect(options.nth(1)).toHaveAccessibleDescription('Every use of Write file');
    await options.nth(1).click();
    await expect(options.nth(1)).toHaveAccessibleDescription(/pnpm build$/);
    // By the digit it wears.
    await options.first().focus();
    await page.keyboard.press('2');
    await expect(chat.lastReply).toContainText('Checklist done');

    await chat.sendAndSettle('ship it', { expect: 'Checklist done' });
    await expect(rows(chat, 'resolved')).toHaveCount(4);

    await page.locator('#new-chat').click();
    await chat.send('ship it');
    await expect(options).toHaveCount(3);
});
