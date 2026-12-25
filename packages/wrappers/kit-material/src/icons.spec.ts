import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APARTE_ICON_GLYPHS } from '../../../core/src/icons/glyphs';
import { PATHS } from './icons';

describe('the icons of Material', () => {
  it('has one for every name core knows: a row of buttons is of one family', () => {
    expect(Object.keys(APARTE_ICON_GLYPHS).filter((name) => !PATHS[name])).toEqual([]);
  });

  it('is path data alone: it is written in an attribute, never as markup', () => {
    for (const [name, path] of Object.entries(PATHS))
      expect(path, name).toMatch(/^[Mm][\d\s.,MmLlHhVvCcSsQqTtAaZz-]+$/);
  });
});

it('the contract is written in the file, not read from core: a later core knows what this one was written for', () => {
  expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toMatch(/contract: 1\b/);
});
