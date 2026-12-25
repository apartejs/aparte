import type { Page } from '@playwright/test';

export function frozenNames(): string[];
export function absurdValue(name: string): string | null;
export function knobsThatAct(asked: { open: () => Promise<Page>; js: string; sheet: string; names: string[]; skin?: string; scenes?: string[]; side?: number }): Promise<Set<string>>;
