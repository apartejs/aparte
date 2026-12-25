/**
 * A 1.x and a 2.0 in one page, both as published: an app that upgrades beside a widget that has not, or
 * one page of a site at a time. The first to come defines the tags for the two of them. Each chat keeps
 * the settings of whoever drives it: its Markdown, its words, and the question put to the person.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild') as {
    build(options: object): Promise<{ outputFiles: { text: string }[] }>;
};
const dist = (name: string, file = 'index'): string => path.join(root, 'packages', name, 'dist', `${file}.js`);
const installed = (name: string): string => realpathSync(path.join(root, 'e2e/node_modules', name));
const one = (name: string): string => path.join(installed(`aparte-1-${name}`), 'dist/index.js');

/** The 1.21 from npm, and this repository's build: each with its Markdown, a scripted model and a tool that asks. */
const VERSIONS = {
    1: { '@aparte/core': one('core'), markdown: one('markdown'), scenario: one('scenario') },
    2: {
        '@aparte/core/headless': dist('core', 'index.node'), '@aparte/core/kit': dist('core', 'kit'), '@aparte/core/logic': dist('core', 'logic'), '@aparte/core': dist('core'),
        '@aparte/engine': dist('engine'), '@aparte/kit': dist('plugins/kit'), markdown: dist('plugins/streaming-markdown'), scenario: dist('providers/ai/scenario'),
    },
};
type Version = keyof typeof VERSIONS;
async function library(version: Version): Promise<string> {
    const { outputFiles } = await esbuild.build({
        stdin: {
            contents: `import * as core from '@aparte/core'; import { setupStreamingMarkdownProvider } from 'markdown'; import { createScenarioProvider } from 'scenario';
                ${version === 2 ? "import { setupAparteKit } from '@aparte/kit';" : 'const setupAparteKit = () => {};'}
                window.drive${version} = () => {
                    const { aparteGlobalConfig: config, AparteClient, AparteDirectTransport } = core;
                    setupAparteKit(); setupStreamingMarkdownProvider();
                    config.registerAIProvider(createScenarioProvider({ id: 's', name: 'S', models: [{ id: 'm', name: 'M', capabilities: ['streaming', 'function_calling'] }], scenarios: {
                        default: [{ text: 'I ask **first**.' }, { tool: 'send_mail', input: { to: 'a@example.com' } }], sent: { after: 'send_mail', turn: 'It is \`sent\`.' },
                    } }));
                    config.setModelConfig({ defaultProvider: 's', defaultModel: 'm' });
                    config.setTransport(new AparteDirectTransport({ byok: true }));
                    config.registerTool({ name: 'send_mail', description: 'Send', inputSchema: { type: 'object', properties: {} }, needsApproval: true },
                        async (call) => { window.sent = (window.sent ?? 0) + 1; return { toolCallId: call.id, content: 'ok' }; });
                    new AparteClient().start();
                };`,
            resolveDir: path.join(root, 'e2e'), loader: 'js',
        },
        bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error', loader: { '.css': 'empty' }, alias: VERSIONS[version],
    });
    return outputFiles[0]!.text;
}
const KIT_SHEET = path.join(root, 'packages/plugins/kit/dist/index.css');

/** Writes, sees the reply in Markdown, allows the tool, and reads what follows. */
async function converse(page: Page, chat: string): Promise<void> {
    const at = page.locator(chat);
    await at.locator('[contenteditable]').first().click();
    await page.keyboard.type('Send it');
    await page.keyboard.press('Enter');
    await expect(at.locator('aparte-chat-bubble strong').first(), 'the Markdown of who answers').toHaveText('first');
    expect(await page.evaluate(() => (window as unknown as { sent?: number }).sent ?? 0), 'nothing runs before a yes').toBe(0);
    await at.getByRole('button', { name: /^(Allow|Approve)$/ }).click();
    await expect(at.locator('aparte-chat-bubble code', { hasText: 'sent' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { sent?: number }).sent)).toBe(1);
}

for (const [first, driver] of [[1, 2], [2, 1]] as const) {
    test(`the elements of a ${first}.x, driven by a ${driver}.x: the reply is formatted, and the approval is asked`, async ({ page }) => {
        await page.setContent('<!doctype html><html lang="en"><body><aparte-chat id="chat" style="height: 500px"></aparte-chat></body></html>');
        await page.addStyleTag({ content: readFileSync(first === 1 ? path.join(installed('aparte-1-core'), 'dist/index.css') : KIT_SHEET, 'utf8') });
        for (const version of [first, driver] as const) await page.addScriptTag({ content: await library(version) });
        await page.evaluate((version) => (window as unknown as Record<string, () => void>)[`drive${version}`]!(), driver);
        await converse(page, '#chat');
    });
}

for (const order of ['the widget first', 'the app first']) {
    test(`the n8n widget as published, beside an app in 2.0, ${order}: each its own chat`, async ({ page, baseURL }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const widget = path.join(installed('@aparte/n8n-chat'), 'dist');
        const app = await library(2);
        const scripts = [
            `<script type="module">import { createChat } from '/n8n/cdn/n8n-chat.js';
                createChat({ webhookUrl: location.origin + '/hook', defaultLanguage: 'fr', initialMessages: ['Bonjour du widget'] });</script>`,
            `<script type="module">${app.replaceAll('</script', '<\\/script')}; document.querySelector('main').innerHTML = '<aparte-chat id="mine" style="height: 420px"></aparte-chat>'; window.drive2();</script>`,
        ];
        if (order === 'the app first') scripts.reverse();
        const type = { '.js': 'text/javascript', '.css': 'text/css' } as Record<string, string>;
        await page.route('**/*', async (route) => {
            const { pathname } = new URL(route.request().url());
            if (pathname === '/two') {
                return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Two versions</title><link rel="stylesheet" href="/n8n/style.css"><link rel="stylesheet" href="/kit.css"><body><main style="width: 420px"></main>${scripts.join('')}</body></html>` });
            }
            if (pathname === '/hook') return route.fulfill({ json: { output: 'The widget says **hello**.' } });
            const file = pathname === '/kit.css' ? KIT_SHEET : pathname.startsWith('/n8n/') ? path.join(widget, pathname.slice(5)) : '';
            return file && existsSync(file) ? route.fulfill({ contentType: type[path.extname(file)] ?? 'text/plain', body: readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
        });
        await page.goto(`${baseURL}/two`);
        await expect(page.locator('#mine')).toBeVisible();
        await converse(page, '#mine');

        const corner = page.locator('aparte-launcher').last();
        await corner.getByRole('button').last().click();
        await expect(corner.getByText('Bonjour du widget'), 'it opens').toBeVisible();
        await corner.locator('[contenteditable]').click();
        await page.keyboard.type('Salut');
        await page.keyboard.press('Enter');
        await expect(corner.locator('aparte-chat-bubble strong'), 'a message leaves, and its answer is formatted').toHaveText('hello');
        await expect(corner.getByText('Démarrez une conversation'), 'in its own words').toHaveCount(1);
        await expect(page.locator('#mine aparte-chat-bubble'), 'neither chat hears the other').toHaveCount(2);
        expect(errors).toEqual([]);
    });
}
