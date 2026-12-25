import { expect, test, type Page } from '@playwright/test';
import type { Checked } from '../kit/check';
import type {} from '../kit/harness';
import { limits } from '../kit/limits';

/**
 * The checker a reader copies beside a kit of their own (`e2e/kit/check.ts`, on the page "Draw the chat with your own
 * components"): it finds nothing to say of a kit that is whole, and names what a faulty one does not do. It is a script
 * in a page, not a person at a keyboard: `kit-conformance` judges our kits, this only has to be right.
 */
async function check(page: Page, query = '', within = ''): Promise<Checked[]> {
    page.setDefaultNavigationTimeout(30_000);
    await page.goto(`/conformance/${query}`);
    await page.waitForFunction(() => document.documentElement.dataset['conformance'] === 'ready');
    return page.evaluate((css) => window.conformance.check(css), within);
}
const missing = (rows: Checked[]): Record<string, string> => Object.fromEntries(rows.filter((row) => row.missing).map((row) => [row.role, row.missing]));

for (const [kit, query, drawnBy] of [['app', '', 'your component'], ['vanilla', '?kit=vanilla', 'your component'], ['aparte', '?kit=aparte', 'your classes'], ['native', '?kit=native', 'the browser']] as const) {
    test(`[${kit}] the checker finds nothing to say of a kit that is whole`, async ({ page }) => {
        const rows = await check(page, query);
        expect(missing(rows)).toEqual({});
        expect(rows.map((row) => row.role)).toEqual(['button', 'actions', 'menu', 'dialog', 'field', 'choice', 'select', 'tabs']);
        expect([...new Set(rows.map((row) => row.drawnBy))]).toEqual([kit === 'app' && limits().drawsByClass ? 'your classes' : drawnBy]);
        expect(await page.evaluate(() => document.querySelectorAll('[data-aparte-layer], [data-aparte-chat]:not(.stage-chat)').length), 'it takes away what it put').toBe(0);
    });
}

/** The files a reader starts from, in each framework (`src/start/my-kit`): three roles, and the browser's for the rest. */
test('[start] the checker finds nothing to say of the kit a reader starts from', async ({ page }) => {
    const rows = await check(page, '?kit=start&start');
    expect(missing(rows)).toEqual({});
    expect(rows.filter((row) => row.drawnBy === 'your component').map((row) => row.role)).toEqual(['button', 'dialog', 'field']);
});

/** `shadow-kit.ts`: its button is in a shadow root, and wants something of the app around it. */
test('[vanilla] a control in a shadow root is read, and a component is drawn where the app is', async ({ page }) => {
    const button = (rows: Checked[]): Checked => rows.find((row) => row.role === 'button')!;
    expect(button(await check(page, '?kit=shadow')).missing, 'out of the app').toMatch(/it threw.*no theme/);
    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<main data-app-theme></main>'); });
    expect(button(await page.evaluate(() => window.conformance.check('[data-app-theme]')))).toEqual({ role: 'button', drawnBy: 'your component', missing: '' });
});

/** What a fault of `kit-vanilla` makes the checker say, by the words of the page of the guide. */
const SEEN: Record<string, RegExp> = {
    'no-ready': /slot\.ready/, 'no-part': /data-aparte-part/, 'deaf': /draw again when `update` comes/, 'leaves-everything': /leave nothing behind/,
    'acts-twice': /call `onAct\(id\)` once/, 'no-onclosed': /call `onClosed`/, 'escape-leaks': /stop that Escape/,
    'outside-layer': /slot\.layer/, 'keeps-removed': /take away an action/, 'no-tab-stop': /one tab stop/, 'no-way-in': /one tab stop/, 'no-invalid': /aria-invalid/,
    'falls': /it threw/, 'nameless-at-a-point': /opens at a point/, 'silent-done': /doneLabel/, 'silent-choice': /screen reader/, 'veil-takes-focus': /around a question is pressed/, 'half-a-line': /second line/,
};
for (const [fault, says] of Object.entries(SEEN)) {
    test(`[fault] the checker sees ${fault}`, async ({ page }) => {
        expect(Object.values(missing(await check(page, `?kit=vanilla&fault=${fault}`))).join('\n')).toMatch(says);
    });
}
