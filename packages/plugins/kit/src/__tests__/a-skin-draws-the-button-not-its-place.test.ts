/**
 * A suggestion, a version's arrow or the button that scrolls down is drawn in a place core keeps:
 * the class is on the place, which draws nothing. A skin that aims at it is mute, with no error, so
 * it writes `.aparte-suggestion > .aparte-btn`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const at = fileURLToPath(new URL('../styles/skins', import.meta.url));
const PLACE = 'aparte-(?:suggestion|scroll-btn|branch-prev|branch-next|checkpoint__action|caa-button|cact-button|cc-button|action-button|launcher__close|launcher__maximize)';
/** The class, with nothing after it that goes inside: `.aparte-suggestion.aparte-btn`, `.aparte-suggestion::before`. */
const onThePlace = (css: string): string[] => [...css.matchAll(new RegExp(`\\.${PLACE}(?![\\w-])(?!\\s*>|\\s+[.*[:a-z])[^\\n]{0,24}`, 'g'))].map((m) => m[0].trim());

it('knows one when it reads it', () => {
    expect(onThePlace('.aparte-suggestion.aparte-btn {}\n.aparte-suggestion::before {}\n.aparte-scroll-btn {}\n:not(.aparte-suggestion) {}')).toHaveLength(4);
    expect(onThePlace('.aparte-suggestion > .aparte-btn {}\n.aparte-scroll-btn [data-aparte-part] {}\n--aparte-scroll-btn-shadow: none')).toEqual([]);
});

it.each(readdirSync(at).filter((name) => name.endsWith('.css')))('%s', (name) => {
    expect(onThePlace(readFileSync(join(at, name), 'utf8').replace(/\/\*[^]*?\*\//g, ''))).toEqual([]);
});
