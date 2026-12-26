import type { Page } from '@playwright/test';

export const AT: number;
export const PNG: string;
export const SCENES: Record<string, (png: string, at: number) => void | Promise<void>>;
export const STATES: Record<string, (page: Page) => Promise<void>>;
/** One element of the page: its name with its classes, and its computed styles, by pseudo-element. */
export interface ReadElement { name: string; styles: Record<'' | '::before' | '::after', Record<string, string> | null> }
export function coreInPage(core?: string, engine?: string): Promise<string>;
export function drawScene(page: Page, js: string, css: string, scene: string, options?: { kit?: boolean }): Promise<void>;
export function setSheet(page: Page, css: string): Promise<void>;
export function readStyles(page: Page): Promise<ReadElement[]>;
export function styleChanges(before: ReadElement[], after: ReadElement[]): string[];
/** The same page, with cards of `@aparte/plugin-cards` as `window.cards`, by name. */
export function cardsInPage(names: string[]): Promise<string>;
/** The same page, with the plugins that draw buttons of their own as `window.artifacts`, `window.diff`…, and `window.kits.defineKit`. */
export function pluginsInPage(): Promise<string>;
/** `e2e/kit/places.ts` with its plugins, for a page of `e2e/kit/realchat.ts`: it leaves `window.places`. */
export function placesInPage(): Promise<string>;
