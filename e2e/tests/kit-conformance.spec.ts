import { expect, test, type Page } from '@playwright/test';
import { FAULTS } from '../kit/faults';
import { scenarios, tools, type Has, type Scenario } from '../kit/scenarios';

/**
 * The kit conformance suite (`e2e/kit/`): every scenario on every kit, then the proof that each
 * fault is seen. A title starts with the kit it runs on, and each project of the config picks its
 * own with `grep`: `[native]`, `[aparte]`, `[vanilla]` and `[mixed]` for `apps/examples/kit-vanilla`,
 * `[app]` for an app with a single kit of its own, `[fault]` for the faults.
 */

const KITS = ['native', 'aparte', 'vanilla', 'mixed'] as const;

test.use({ viewport: { width: 1000, height: 760 } });

async function play(page: Page, engine: string, scenario: Scenario, query: string, ready?: () => void): Promise<void> {
    // A wrong kit fails on a missing element: soon enough for the test to say which.
    page.setDefaultTimeout(15_000);
    // Loading is not what is timed: a cold dev server takes longer than any action.
    page.setDefaultNavigationTimeout(30_000);
    // A component that throws is replaced by the browser's element, and the page looks fine.
    const fell: string[] = [];
    page.on('console', (m) => { if (/ failed on "/.test(m.text())) fell.push(m.text().slice(0, 200)); });
    await page.goto(`/conformance/${query}`);
    await page.waitForFunction(() => document.documentElement.dataset['conformance'] === 'ready');
    ready?.();
    const has = await page.evaluate(() => Object.fromEntries(
        (['button', 'actions', 'menu', 'dialog', 'field', 'choice', 'select', 'tabs'] as const)
            .map((role) => [role, window.conformance.has(role)]),
    )) as Has;
    await scenario.play(tools(page, engine, has));
    const errors = await page.evaluate(() => window.conformance.errors.filter((e) => !/faulty|ResizeObserver loop/.test(e)));
    expect(errors, 'no page error').toEqual([]);
    if (!/throws/.test(scenario.title)) expect(fell, 'every role was drawn by the kit').toEqual([]);
}

for (const kit of KITS) {
    for (const scenario of scenarios) {
        test(`[${kit}] ${scenario.title}`, async ({ page, browserName }) => {
            await play(page, browserName, scenario, `?kit=${kit}`);
        });
    }
}

for (const scenario of scenarios) {
    test(`[app] ${scenario.title}`, async ({ page, browserName }) => {
        await play(page, browserName, scenario, '');
    });
}

for (const [fault, { scenario: title }] of Object.entries(FAULTS)) {
    const scenario = scenarios.find((s) => s.title === title);
    if (!scenario) throw new Error(`fault '${fault}' names no scenario: '${title}'`);
    test(`[fault] ${fault} is seen by "${title}"`, async ({ page, browserName }) => {
        // Said once the page is there: a fault that does not load proves nothing.
        await play(page, browserName, scenario, `?kit=vanilla&fault=${fault}`, () => test.fail());
    });
}
