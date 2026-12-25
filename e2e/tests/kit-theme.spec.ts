import { expect, test, type Page } from '@playwright/test';
import { limits } from '../kit/limits';
import { openChat, openRowMenu } from '../kit/open';

/**
 * Whose colours the chat wears when the app has a kit: the app's, light or dark as the APP says,
 * whatever the machine says. Core has colours of its own, and a dark side the machine turns on: a
 * kit's stylesheet has to answer for every one of them.
 */

test.use({ viewport: { width: 1100, height: 800 } });

/** Every `--aparte-*` name the page declares, and what each is worth on the chat, on the page and in `more`. */
const variables = (page: Page, more: string[] = []): Promise<Record<string, Record<string, string>>> => page.evaluate((also) => {
    const names = new Set<string>();
    const walk = (rules: CSSRuleList): void => {
        for (const rule of rules) {
            if (rule instanceof CSSStyleRule) for (const name of rule.style) if (name.startsWith('--aparte-')) names.add(name);
            if ('cssRules' in rule) walk(rule.cssRules as CSSRuleList);
        }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    if (names.size < 200) throw new Error(`only ${names.size} variables read: the sheets were not`);
    const places: Record<string, Element> = { page: document.documentElement, chat: window.realchat.chat };
    for (const css of also) places[css] = document.querySelector(css)!;
    return Object.fromEntries(Object.entries(places).map(([where, el]) => {
        const read = getComputedStyle(el);
        return [where, Object.fromEntries([...names].map((name) => [name, read.getPropertyValue(name).trim()]))];
    }));
}, more);

/** The names two readings do not agree on, with both values. */
const moved = (a: Record<string, string>, b: Record<string, string>): string[] =>
    Object.keys(a).filter((name) => a[name] !== b[name]).map((name) => `${name}: ${a[name]} -> ${b[name]}`);

for (const [mode, query] of [['light', ''], ['dark', 'dark']] as const) {
    test(`[app] a ${mode} app is ${mode}, on a light machine and on a dark one`, async ({ page }) => {
        const read: Record<string, Record<string, string>>[] = [];
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await openChat(page, query, 2);
            read.push(await variables(page));
        }
        for (const where of ['page', 'chat']) expect.soft(moved(read[0]![where]!, read[1]![where]!), `on the ${where}`).toEqual([]);
    });

    /**
     * The proof the list is whole: every value core has a dark side for is written over, with a colour
     * nobody chose, at the weight core gives it. A name the kit's sheet forgot lets it through.
     */
    test(`[app] in a ${mode} app, none of core's own colours is left`, async ({ page }) => {
        await openChat(page, query, 2);
        // The names worth one thing by day and another by night: what a `var()` says twice alike follows by itself.
        const names = await page.evaluate(() => {
            const sides: Record<'day' | 'night', Map<string, string>> = { day: new Map(), night: new Map() };
            const walk = (rules: CSSRuleList): void => {
                for (const rule of rules) {
                    if (rule instanceof CSSStyleRule) {
                        const side = rule.selectorText.startsWith(':where([data-aparte-theme="light"])') ? 'day' : rule.selectorText.startsWith(':where([data-aparte-theme="dark"])') ? 'night' : null;
                        if (side) for (const name of rule.style) if (name.startsWith('--')) sides[side].set(name, rule.style.getPropertyValue(name).trim());
                    }
                    if ('cssRules' in rule) walk(rule.cssRules as CSSRuleList);
                }
            };
            for (const sheet of document.styleSheets) walk(sheet.cssRules);
            return [...sides.night].filter(([name, value]) => sides.day.get(name) !== value).map(([name]) => name);
        });
        const base = await variables(page);
        expect(names.length, 'the values core has two sides of').toBeGreaterThan(25);
        await page.evaluate((all) => {
            const sheet = document.createElement('style');
            const body = all.map((name) => `${name}: rgb(1 200 3);`).join(' ');
            sheet.textContent = `:where(:root), :where([data-aparte-theme]) { ${body} } html:not([data-aparte-theme], [data-aparte-skin]) { ${body} }`;
            // Beside core's sheet, so that a tie is won, and before the kit's: its own weight has to do.
            document.head.prepend(sheet);
            document.head.append(sheet.cloneNode(true));
        }, names);
        const after = await variables(page);
        for (const where of ['page', 'chat']) expect.soft(moved(base[where]!, after[where]!), `on the ${where}`).toEqual([]);
    });
}

test('[app] the app changes its theme with a menu open: the menu follows', async ({ page }) => {
    await openChat(page, '', 2);
    await openRowMenu(page, 'c1');
    // What is painted under the entries: a library may put its menu on a paper of its own.
    const ground = (): Promise<string> => page.getByRole('menu').first().evaluate((menu) => {
        for (let at: Element | null = menu; at; at = at.parentElement) {
            const color = getComputedStyle(at).backgroundColor;
            if (color !== 'rgba(0, 0, 0, 0)') return color;
        }
        return 'none';
    });
    const light = await ground();
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await expect.poll(ground).not.toBe(light);
    const now = await variables(page);
    await page.keyboard.press('Escape');
    await openChat(page, 'dark', 2);
    expect(moved((await variables(page))['chat']!, now['chat']!), 'the chat is that of a dark app').toEqual([]);
});

test('[app] a dark part of a light app is dark, on a light machine and on a dark one', async ({ page }) => {
    const say = limits().darkPart;
    test.skip(!say, 'the library is light or dark for the whole page');
    await openChat(page, 'dark', 2);
    const dark = (await variables(page))['page']!;
    for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await openChat(page, '', 2);
        await page.evaluate(([name, value]) => {
            const part = document.body.appendChild(document.createElement('div'));
            part.id = 'part';
            part.setAttribute(name, value);
            part.dataset['aparteTheme'] = 'dark';
        }, say!);
        expect.soft(moved(dark, (await variables(page, ['#part']))['#part']!), `on a ${colorScheme} machine`).toEqual([]);
    }
});
