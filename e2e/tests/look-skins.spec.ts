/**
 * Every skin of `@aparte/kit` can be read: each part of the kit and of the chat, at rest and under
 * the pointer, by day and by night, and code in the skin's own colours.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { AXE, unread } from '../helpers/unread';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

const at = (path: string): string => fileURLToPath(new URL(`../../packages/plugins/kit/${path}`, import.meta.url));
/** `classic` gives back the colours of the 1.x, as they were: nobody chooses them today. */
const SKINS = readdirSync(at('src/styles/skins')).map((file) => file.replace('.css', '')).filter((name) => name !== 'classic');
/** A skin of one light says so: its values hold whatever the theme around it. */
const lights = (skin: string): string[] => {
    const only = /\bcolor-scheme: (light|dark);/.exec(readFileSync(at(`src/styles/skins/${skin}.css`), 'utf8'));
    return only ? [only[1]!] : ['light', 'dark'];
};
/** The parts of the kit, then the chat in each state that brings a colour of its own. */
const SCENES = ['parts', 'chat', 'branches', 'approval', 'questions', 'one', 'several', 'shell', 'row menu', 'prose', 'around', 'open list', 'beside the thread'];
const CODE = ['keyword', 'string', 'string-expression', 'constant', 'function', 'link'].map((token) => `--aparte-code-token-${token}`);
const MOVES = 'button, a[href], aparte-option, .aparte-menu__item, .aparte-conv-item, .aparte-elic-option, .aparte-field-choice, .aparte-tool-summary, .aparte-accordion__header, .aparte-field, .aparte-tabs__tab, .aparte-segmented__item';

let js = '';
const sheets: Record<string, string> = {};
test.beforeAll(async () => {
    js = await coreInPage();
    const whole = readFileSync(at('dist/index.css'), 'utf8');
    for (const skin of SKINS) sheets[skin] = whole + readFileSync(at(`dist/skins/${skin}.css`), 'utf8');
});
// No trace: it copies the page at each of a hundred gestures, and a reading of twelve seconds took four minutes.
test.use({ trace: 'off', viewport: { width: 1000, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

test('there is a skin to read, and each is built', () => {
    expect(SKINS.length).toBeGreaterThanOrEqual(7);
    for (const skin of SKINS) expect(existsSync(at(`dist/skins/${skin}.css`)), skin).toBe(true);
});

test("a class of the app's on the chat beats every skin, whichever sheet is last", async ({ page }) => {
    for (const skin of SKINS) {
        for (const [onPage, onChat] of [[`data-aparte-skin="${skin}"`, ''], ['', `data-aparte-skin="${skin}"`]]) {
            await page.setContent(`<!doctype html><html ${onPage}><style>.mine { --aparte-primary: rgb(1, 2, 3); --aparte-font-scale: 3; --aparte-radius-unit: 7px; }</style><style>${sheets[skin]}</style><body><aparte-chat class="mine" ${onChat}></aparte-chat></body></html>`);
            const read = await page.evaluate(() => ['--aparte-primary', '--aparte-font-scale', '--aparte-radius-unit'].map((name) => getComputedStyle(document.querySelector('aparte-chat')!).getPropertyValue(name)));
            expect(read, skin).toEqual(['rgb(1, 2, 3)', '3', '7px']);
        }
    }
});

test('what the browser opens stays where it puts it', async ({ page }) => {
    for (const skin of SKINS) {
        await page.setContent(`<!doctype html><html data-aparte-skin="${skin}"><style>${sheets[skin]}</style><body><div style="height:3000px"></div><dialog class="aparte-dialog">A dialog</dialog><div class="aparte-popover" popover>A popover</div><div class="aparte-menu" popover>A menu</div></body></html>`);
        const placed = await page.evaluate(() => {
            const read = (one: Element): string => getComputedStyle(one).position;
            const [dialog, ...others] = [...document.querySelectorAll<HTMLElement>('dialog, [popover]')];
            (dialog as HTMLDialogElement).showModal();
            const first = read(dialog!);
            (dialog as HTMLDialogElement).close();
            return [first, ...others.map((one) => { one.showPopover(); return read(one); })];
        });
        expect(placed, skin).toEqual(['fixed', 'fixed', 'fixed']);
    }
});

test('a question, its words, the message box and code each take the colour an app gives them', async ({ page }) => {
    const PIECES = [
        ['--aparte-message-content-bg-user', '.aparte-message[data-role="user"] .aparte-message-content', 'ground'], ['--aparte-message-content-text-user', '.aparte-message[data-role="user"] .aparte-content', 'words'],
        ['--aparte-input-bg', '.aparte-composer-shell', 'ground'], ['--aparte-code-bg', '.aparte-segment-code', 'ground'],
    ] as const;
    const deaf: string[] = [];
    for (const skin of SKINS) {
        await drawScene(page, js, sheets[skin]!, 'chat');
        for (const mode of lights(skin)) {
            for (const [variable, piece, what] of PIECES) {
                const drawn = await page.evaluate(([skin, mode, variable, piece, what]) => {
                    Object.assign(document.documentElement.dataset, { aparteSkin: skin, aparteTheme: mode });
                    const el = document.querySelector(piece)!;
                    const read = (): string => (what === 'words' ? getComputedStyle(el).color : ['', '::before'].map((part) => { const { backgroundColor, backgroundImage } = getComputedStyle(el, part || undefined); return `${backgroundColor} ${backgroundImage}`; }).join());
                    const mine = document.createElement('style'), first = read();
                    mine.textContent = `[data-aparte-theme="${mode}"], [data-aparte-theme="${mode}"] :is(aparte-chat, [data-aparte-chat]) { ${variable}: rgb(1, 2, 3); }`;
                    document.head.append(mine);
                    const then = read();
                    mine.remove();
                    return { first, then };
                }, [skin, mode, variable, piece, what] as const);
                if (drawn.first === drawn.then) deaf.push(`${skin}, ${mode}: ${variable}`);
            }
        }
    }
    expect(deaf).toEqual([]);
});

test('the accent and the words an app sets reach the light around a question, and the plain buttons', async ({ page }) => {
    const stay: string[] = [];
    for (const skin of SKINS) {
        for (const mode of lights(skin)) {
            await drawScene(page, js, sheets[skin]!, 'chat');
            const [first, then] = await page.evaluate(([skin, mode]) => {
                Object.assign(document.documentElement.dataset, { aparteSkin: skin, aparteTheme: mode });
                const chat = document.querySelector('aparte-chat')!, plain = chat.appendChild(document.createElement('i'));
                plain.style.color = 'var(--aparte-neutral)';
                const read = (): { plain: string; around: string } => { const { boxShadow, borderTopColor } = getComputedStyle(document.querySelector('.aparte-message[data-role="user"] .aparte-message-content')!); return { plain: getComputedStyle(plain).color, around: `${borderTopColor} ${boxShadow}` }; };
                const first = read();
                document.head.appendChild(document.createElement('style')).textContent = `[data-aparte-theme="${mode}"], [data-aparte-theme="${mode}"] :is(aparte-chat, [data-aparte-chat]) { --aparte-primary: rgb(20, 90, 200); --aparte-text: rgb(30, 60, 90); --aparte-text-muted: rgb(60, 90, 120); }`;
                return [first, read()];
            }, [skin, mode] as const);
            if (first!.plain === then!.plain) stay.push(`${skin}, ${mode}: a plain button is still ${first!.plain}`);
            if (skin === 'neon') expect(then!.around.match(/(?:rgba?|oklch|color)\((?:[^()]|\([^()]*\))*\)/g)!.filter((one) => first!.around.includes(one))).toEqual([]);
        }
    }
    expect(stay).toEqual([]);
});

test('a light box in a dark page wears a skin by day, and a dark one in a light page by night', async ({ page }) => {
    for (const skin of SKINS.filter((name) => lights(name).length > 1)) {
        const ground = async (html: string, box: string): Promise<string> => {
            await page.setContent(`<!doctype html><html ${html}><style>${sheets[skin]}</style><body><section ${box}><aparte-chat data-aparte-skin="${skin}"></aparte-chat></section></body></html>`);
            return page.evaluate(() => getComputedStyle(document.querySelector('aparte-chat')!).getPropertyValue('--aparte-bg'));
        };
        const [day, night] = [await ground('data-aparte-theme="light"', ''), await ground('data-aparte-theme="dark"', '')];
        expect(day, skin).not.toBe(night);
        expect(await ground('data-aparte-theme="dark"', 'data-aparte-theme="light"'), skin).toBe(day);
        expect(await ground('data-aparte-theme="light"', 'data-aparte-theme="dark"'), skin).toBe(night);
        await page.emulateMedia({ colorScheme: 'dark' });
        expect(await ground('', 'data-aparte-theme="light"'), `${skin}, on a dark machine`).toBe(day);
        await page.emulateMedia({ colorScheme: 'light' });
    }
});

for (const skin of SKINS) {
    for (const mode of lights(skin)) {
        test.describe(`${skin}, ${mode}`, () => {
            // On the machine of the other light: what the skin forgot would show.
            test.use({ colorScheme: lights(skin).length > 1 ? (mode as 'light' | 'dark') : mode === 'light' ? 'dark' : 'light' });

            test('is read, at rest and under the pointer', async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'colours are worked out alike in the three browsers; this is a hundred readings');
                test.setTimeout(120_000);
                const found: string[] = [];
                for (const scene of SCENES) {
                    await drawScene(page, js, sheets[skin]!, scene);
                    await page.evaluate((name) => { document.documentElement.dataset.aparteSkin = name; }, skin);
                    await page.evaluate(AXE);
                    found.push(...(await unread(page)).map((one) => `${scene}: ${one}`));
                    if (scene === 'several') {
                        await page.locator('.aparte-elic-options input').first().check({ force: true });
                        found.push(...(await unread(page)).map((one) => `${scene}, chosen: ${one}`));
                    }
                    // One of each kind: two rows of a menu are the same row.
                    const kinds = await page.evaluate((moves) => {
                        const seen = new Set<string>();
                        return [...document.querySelectorAll<HTMLElement>(moves)].flatMap((el, i) => {
                            const kind = `${el.localName}.${el.className}${el.getAttribute('aria-pressed') ?? ''}${el.getAttribute('aria-selected') ?? ''}${el.hasAttribute('data-active')}`;
                            const box = el.getBoundingClientRect();
                            if (seen.has(kind) || !el.textContent!.trim() || box.width < 2 || box.top < 0 || box.bottom > innerHeight || el.matches(':disabled')) return [];
                            seen.add(kind);
                            el.dataset['kind'] = String(i);
                            return [`[data-kind="${i}"]`];
                        });
                    }, MOVES);
                    for (const kind of kinds) {
                        const box = await page.locator(kind).boundingBox();
                        if (!box) continue;
                        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                        found.push(...(await unread(page, kind)).map((one) => `${scene}, under the pointer: ${one}`));
                    }
                    await page.mouse.move(0, 0);
                }
                expect([...new Set(found)]).toEqual([]);
            });

            test('shows where the keyboard is, on each kind of control', async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'a picture at each stop, of the same sheet');
                test.setTimeout(120_000);
                const blind: string[] = [];
                for (const scene of ['parts', 'one', 'shell']) {
                    await drawScene(page, js, sheets[skin]!, scene);
                    await page.evaluate((name) => { document.documentElement.dataset.aparteSkin = name; }, skin);
                    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
                    const seen = new Set<string>();
                    for (let i = 0; i < 60; i++) {
                        await page.keyboard.press('Tab');
                        const stop = await page.evaluate(() => {
                            const el = document.activeElement as HTMLElement;
                            if (el === document.body) return null;
                            const box = (el.closest('.aparte-segmented__item, .aparte-field-choice, .aparte-composer-shell, .aparte-conv-item, .aparte-field-group') ?? el).getBoundingClientRect();
                            return { kind: `${el.localName}.${el.className}${el.getAttribute('aria-pressed') ?? ''}${el.getAttribute('aria-selected') ?? ''}`, x: box.x - 9, y: box.y - 9, width: box.width + 18, height: box.height + 18 };
                        });
                        if (!stop) break;
                        const clip = { x: Math.max(0, stop.x), y: Math.max(0, stop.y), width: stop.width, height: stop.height };
                        // A text box of 1995 shows its caret and nothing else, and a picture has no caret.
                        if (skin === 'retro-95' && stop.kind.includes('aparte-ci-editor')) continue;
                        if (seen.has(stop.kind) || clip.y + clip.height > 900 || clip.width < 20) continue;
                        seen.add(stop.kind);
                        const on = await page.screenshot({ clip });
                        await page.evaluate(() => { const el = document.activeElement as HTMLElement; (window as unknown as { was: HTMLElement }).was = el; el.blur(); });
                        const off = await page.screenshot({ clip });
                        await page.evaluate(() => { (window as unknown as { was: HTMLElement }).was.focus(); });
                        const moved = await page.evaluate(async (two) => {
                            const [a, b] = await Promise.all(two.map(async (png) => {
                                const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
                                const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
                                pen.drawImage(picture, 0, 0);
                                return pen.getImageData(0, 0, picture.width, picture.height).data;
                            }));
                            let count = 0;
                            for (let i = 0; i < a!.length; i += 4) if (Math.abs(a![i]! - b![i]!) + Math.abs(a![i + 1]! - b![i + 1]!) + Math.abs(a![i + 2]! - b![i + 2]!) > 120) count++;
                            return count;
                        }, [on, off].map((png) => png.toString('base64')));
                        // A dotted ring half under its neighbour is twenty.
                        if (moved < 20) blind.push(`${scene}: ${stop.kind} (${moved} pixels)`);
                    }
                    expect(seen.size, `${scene} has stops`).toBeGreaterThan(scene === 'parts' ? 15 : 1);
                }
                expect(blind).toEqual([]);
            });

            test('writes code in its own colours, which are read', async ({ page }) => {
                await page.setContent(`<!doctype html><html data-aparte-skin="${skin}"><style>${sheets[skin]}</style><body><aparte-chat></aparte-chat></body></html>`);
                const read = await page.evaluate((names) => {
                    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
                    const chat = document.querySelector('aparte-chat')!;
                    const light = (name: string): number => {
                        const probe = chat.appendChild(document.createElement('i'));
                        probe.style.color = `var(${name}, #7f7f7f)`;
                        for (const layer of ['#fff', getComputedStyle(probe).color]) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
                        probe.remove();
                        const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
                    };
                    const ground = light('--aparte-code-bg');
                    return names.map((name) => {
                        const [low, high] = [ground, light(name)].sort((a, b) => a - b);
                        return { name, ratio: (high! + 0.05) / (low! + 0.05) };
                    });
                }, [...CODE, '--aparte-text', '--aparte-text-muted']);
                for (const { name, ratio } of read) expect(ratio, name).toBeGreaterThanOrEqual(4.5);
            });
        });
    }
}
