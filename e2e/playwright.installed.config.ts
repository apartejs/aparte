import { defineConfig, devices } from '@playwright/test';

/**
 * The kit suite, on an app that installed its kit as a reader does (`e2e/kits/install.mjs`, which
 * serves the build and sets these two): what the example of the repository passes, the installed one does.
 */
const { KIT_URL, KIT_PROJECT = 'kit-shadcn', KIT_ENGINE = 'chromium' } = process.env;
if (!KIT_URL) throw new Error('KIT_URL is the address of an installed app: run `node e2e/kits/install.mjs --kit <name>`');

export default defineConfig({
    testDir: './tests',
    testMatch: /[\\/]kit-(conformance|gestures|look|theme|check|installed)\.spec\.ts$/,
    fullyParallel: true,
    workers: process.env.CI ? 4 : 8,
    retries: process.env.CI ? 1 : 0,
    reporter: [['list']],
    timeout: 45_000,
    expect: { timeout: 20_000 },
    use: { viewport: { width: 1000, height: 720 }, trace: 'retain-on-failure', screenshot: 'only-on-failure', baseURL: KIT_URL },
    // The name is the example's: what its library cannot do is listed by project (`e2e/kit/limits.ts`).
    projects: [{
        name: KIT_ENGINE === 'chromium' ? KIT_PROJECT : `${KIT_PROJECT}-${KIT_ENGINE}`,
        grep: /\[app\] /,
        use: { ...devices[{ chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' }[KIT_ENGINE]!] },
    }],
});
