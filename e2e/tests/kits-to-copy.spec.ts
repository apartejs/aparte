import { expect, test, type Page } from '@playwright/test';
import { gatedViolations, settleTransitions } from '../helpers/axe.js';
import type {} from '../kit/realchat';

/**
 * What the sheet of a kit to copy owes the app: the chat wears the app's colours, light and dark,
 * and nothing of it follows the machine. The gestures and the conformance judge the rest.
 */

test.use({ viewport: { width: 1100, height: 800 } });

async function open(page: Page, query = ''): Promise<void> {
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    await page.goto(`/?n=8${query}`);
    await page.waitForFunction(() => document.documentElement.dataset['realchat'] === 'ready'
        && document.querySelectorAll('aparte-chat-bubble').length >= 8);
}

/** Every `--aparte-*` of the page, as the chat has it. */
const variables = (page: Page): Promise<Record<string, string>> => page.evaluate(() => {
    const names = new Set<string>();
    const read = (rules: CSSRuleList): void => {
        for (const rule of rules) {
            for (const [name] of rule.cssText.matchAll(/--aparte-[\w-]+/g)) names.add(name);
            if ('cssRules' in rule) read(rule.cssRules as CSSRuleList);
        }
    };
    for (const sheet of document.styleSheets) read(sheet.cssRules);
    const style = getComputedStyle(window.realchat.chat);
    return Object.fromEntries([...names].sort().map((name) => [name, style.getPropertyValue(name).trim()]));
});

for (const theme of ['light', 'dark'] as const) {
    const query = theme === 'dark' ? '&dark' : '';

    test(`[app] in a ${theme} app, no variable of the chat follows the machine`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: 'light' });
        await open(page, query);
        const day = await variables(page);
        expect(Object.keys(day).length, 'the sheets were read').toBeGreaterThan(200);
        await page.emulateMedia({ colorScheme: 'dark' });
        const night = await variables(page);
        expect(Object.keys(day).filter((name) => day[name] !== night[name])).toEqual([]);
    });

    test(`[app] in a ${theme} app, everything that opens can be read`, async ({ page }) => {
        test.slow(); // seven scans
        // The machine says the contrary of the app.
        await page.emulateMedia({ colorScheme: theme === 'dark' ? 'light' : 'dark' });
        await open(page, query);
        const scan = async (what: string, over = ''): Promise<void> => {
            await settleTransitions(page);
            const found = await gatedViolations(page, over || undefined);
            expect.soft(found, what).toEqual([]);
        };
        await scan('the chat');
        const row = page.locator('[data-conv-id="c1"]');
        await row.hover();
        await row.locator('[data-aparte-part="trigger"]').first().click();
        await expect(page.getByRole('menu').first()).toBeVisible();
        await scan('the menu', '[role=menu]');
        await page.getByRole('menuitem', { name: /^Move/ }).click();
        await expect(page.getByRole('menuitem', { name: 'Documents' })).toBeVisible();
        await scan('the sub-menu', '[role=menu]');
        for (let i = 0; i < 2 && await page.getByRole('menu').count(); i++) {
            await page.keyboard.press('Escape');
            await settleTransitions(page);
        }
        await expect(page.getByRole('menu')).toHaveCount(0);
        const list = page.locator('aparte-model-selector [data-aparte-part="trigger"]').first();
        if (await list.evaluate((e) => e.tagName !== 'SELECT')) {
            await list.click();
            await expect(page.getByRole('listbox').first()).toBeVisible();
            await scan('the list', '[role=listbox]');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('listbox')).toHaveCount(0);
        }
        await row.hover();
        await row.locator('[data-aparte-part="trigger"]').first().click();
        await page.getByRole('menuitem', { name: /^Delete/ }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await scan('the question', '[role=alertdialog]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        for (const asks of [
            { kind: 'approval' as const, message: 'Book the table?', details: 'Tomorrow at 13:00', options: [{ value: 'yes', label: 'Book it', tone: 'affirm' as const, description: 'For two' }, { value: 'no', label: 'Not now', tone: 'deny' as const }] },
            { message: 'About the trip', schema: { type: 'object' as const, properties: { city: { type: 'enum' as const, title: 'Which city?', header: 'City', options: [{ value: 'li', label: 'Lille', recommended: true }, { value: 'ly', label: 'Lyon', description: 'By train' }] }, note: { type: 'string' as const, title: 'A note', header: 'Note' } } } },
        ]) {
            await page.evaluate((request) => {
                const stop = new AbortController();
                window.asked = { stop, state: 'open' };
                const { core, chat } = window.realchat;
                core.requestUserInput({ ...request, target: chat, signal: stop.signal }).catch(() => undefined);
            }, asks);
            await expect(page.locator('.aparte-elic-panel')).toBeVisible();
            await scan(asks.message);
            await page.evaluate(() => window.asked!.stop.abort());
            await expect(page.locator('.aparte-elic-panel')).toHaveCount(0);
        }
    });
}

test('[app] every id is there once', async ({ page }) => {
    await open(page);
    expect(await page.evaluate(() => {
        const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
        return ids.filter((id, i) => ids.indexOf(id) !== i);
    })).toEqual([]);
});

test.describe('under a finger', () => {
    test.use({ hasTouch: true });
    test('[app] what a finger presses is 44 px, in the question too', async ({ page, browserName }) => {
        test.skip(browserName === 'firefox', 'no touch emulation in Firefox');
        await open(page);
        const row = page.locator('[data-conv-id="c1"] [data-aparte-part="trigger"]').first();
        const small = async (): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=toolbar] button, [data-conv-id="c1"] button[data-aparte-part], aparte-composer-send button, [role=alertdialog] button')]
            .filter((b) => b.checkVisibility()).map((b) => ({ name: b.getAttribute('aria-label') ?? b.innerText, box: b.getBoundingClientRect() }))
            .filter(({ box }) => Math.round(box.height) < 44 || Math.round(box.width) < 44).map(({ name, box }) => `${name}: ${Math.round(box.width)}x${Math.round(box.height)}`));
        expect.soft(await small(), 'in the chat').toEqual([]);
        await row.click();
        await page.getByRole('menuitem', { name: /^Delete/ }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await settleTransitions(page);
        expect.soft(await small(), 'in the question').toEqual([]);
    });
});

/** The conformance page, for what the chat of this app never asks. */
async function stage(page: Page): Promise<boolean> {
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    await page.goto('/conformance/');
    await page.waitForFunction(() => document.documentElement.dataset['conformance'] === 'ready');
    return page.evaluate(() => window.conformance.has('select') === 'component');
}

test('[app] what is typed in a list stays when more of it arrives', async ({ page }) => {
    test.skip(!await stage(page), 'the browser’s list has no search');
    await page.evaluate(() => window.conformance.mount('s', 'select', {
        label: 'Model', value: 'a', placeholder: 'Choose a model', search: { placeholder: 'Find a model', empty: 'Nothing found' },
        groups: [{ id: 'one', label: 'Home', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }] }, { id: 'two', label: 'Away', loading: true, options: [] }],
    }));
    await page.locator('[data-box="s"] [data-aparte-part="trigger"]').click();
    await page.waitForFunction(() => document.activeElement instanceof HTMLInputElement);
    await page.keyboard.type('brav');
    const names = async (): Promise<string> => (await page.locator('[role=option]').filter({ visible: true }).allInnerTexts()).join(' ');
    await expect.poll(names).toMatch(/^\s*Bravo\s*$/);
    await page.evaluate(() => window.conformance.update<'select'>('s', {
        groups: [{ id: 'one', label: 'Home', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }] }, { id: 'two', label: 'Away', options: [{ value: 'c', label: 'Bravissimo' }, { value: 'd', label: 'Delta' }] }],
    }));
    await expect.poll(names).toMatch(/Bravo[\s\S]*Bravissimo/);
    expect(await names(), 'still looked for').not.toMatch(/Alpha|Delta/);
    await page.keyboard.type('i');
    await expect.poll(names, 'and typed on').toMatch(/^\s*Bravissimo\s*$/);
});

test('[app] a menu whose entries come late still fits the window', async ({ page }) => {
    await stage(page);
    await page.evaluate(() => {
        const chat = window.conformance.stage();
        chat.style.cssText = 'position:fixed;left:20px;bottom:60px;width:300px;height:40px';
        window.conformance.mount('m', 'menu', {
            label: 'Models', trigger: { label: 'Open', icon: 'more' }, entries: null, loadingLabel: 'Loading', open: false,
            onOpenChange(open) { window.conformance.update<'menu'>('m', { open }); },
        }, { parent: chat });
    });
    await page.locator('[data-box="m"]').getByRole('button').click();
    await expect(page.getByText('Loading')).toBeVisible();
    await page.evaluate(() => window.conformance.update<'menu'>('m', { entries: Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, label: `Model ${i + 1}` })) }));
    await expect(page.getByRole('menuitem', { name: 'Model 10' })).toBeVisible();
    await expect.poll(() => page.getByRole('menu').evaluate((menu) => {
        const box = menu.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight;
    }), 'inside the window').toBe(true);
});
