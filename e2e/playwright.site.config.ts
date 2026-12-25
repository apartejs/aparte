import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * The site as it is served: `apps/docs/dist`, already built, behind a static server. The examples' suite never opens it, and
 * a page that plays by itself breaks in ways no build says: it scrolls its reader away, or shows nothing under reduced motion.
 *
 * `pnpm --filter @aparte-workspace/e2e test:site`, after a build of the docs. `SITE_URL` points it at a server that runs.
 */
/** Two checkouts tested at once each have their ports (playwright.config.ts). */
const PORT = 5410 + Number(process.env.E2E_PORT_SHIFT ?? 0);
const site = process.env.SITE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
    testDir: './tests-site',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 2 : 3,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-site' }]] : [['list']],
    timeout: 60_000,
    expect: { timeout: 10_000 },
    use: { baseURL: site, viewport: { width: 1440, height: 900 }, trace: 'on-first-retry', screenshot: 'only-on-failure' },
    projects: [
        { name: 'site', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
        ...(process.env.CI ? [
            { name: 'site-firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } },
            { name: 'site-webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
        ] : []),
    ],
    ...(process.env.SITE_URL ? {} : {
        webServer: {
            command: `node tools/serve-site.mjs ../apps/docs/dist ${PORT}`,
            cwd: fileURLToPath(new URL('.', import.meta.url)),
            url: site,
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
        },
    }),
});
