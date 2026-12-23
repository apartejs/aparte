/**
 * Each Angular bench runs the Angular it is there for.
 *
 * `angular` and `angular22` are one app, the same sources, on two majors: every other spec would
 * stay green with both of them on the same one. `helpers/declared-major.ts` says how that happens.
 */
import { test, expect } from '@playwright/test';
import { declaredMajor } from '../helpers/declared-major';

test('the page runs the Angular its bench declares', async ({ page }, testInfo) => {
    await page.goto('/');
    const major = declaredMajor(`../apps/examples/${testInfo.project.name}`, '@angular/core');
    await expect(page.locator('app-root')).toHaveAttribute('ng-version', new RegExp(`^${major}\\.`));
});
