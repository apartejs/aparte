/**
 * The button, the field, the menu, the dialog and the tabs of `@aparte/kit` are drawn by its own
 * sheet, which an app with another kit does not load. A class of theirs written by core or by a
 * plugin is a bare button there: 14 by 22 px for "Copy". So nothing writes one but the kit: a role
 * is asked for (`mountButton()`), or `roleClass()` gives the classes of the kit in place.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coreRoot } from './read-stylesheet.js';

const packages = join(coreRoot(), '..');
/** As a class or a tag, not in a variable's name (`--aparte-btn-size`), nor in an attribute's (`data-aparte-dialog-open`). */
const LEAVES = /(?<![\w-])aparte-(?:btn|field|fieldset|checkbox|radio|kbd|menu|dialog|tabs|select|option|optgroup|progress-spinner|tooltip)(?![a-z])[\w-]*/g;
/** They keep their names, whoever draws the list or the menu. */
const EVENTS = new Set(['aparte-select-change', 'aparte-select-open', 'aparte-select-close', 'aparte-optgroup-toggle', 'aparte-menu-select']);

/** For good, and why. */
const THEIR_OWN: Record<string, string> = {
    'core/src/roles/aparte-kit.ts': 'our kit: these are its classes',
    'core/src/primitives/select/': 'the element the kit draws its list with',
    'core/src/primitives/progress-spinner/': 'an element of its own',
    'core/src/interop/dialog-triggers.ts': 'opens and closes a `.aparte-dialog` the app wrote',
    'core/src/index.ts': 'defines the two elements',
    'core/src/types/element-map.ts': 'types them',
};

/** Not yet asked as a role, nor dressed by `roleClass()`: each goes with the work it names. */
const STILL_TO_DO: Record<string, string> = {
    'core/src/elicitation/panel.ts': 'the question',
    'core/src/elicitation/approval-panel.ts': 'the approval',
    'core/src/components/elicitation/aparte-elicitation.ts': 'the question',
    'core/src/components/composer/aparte-composer-add-attachment.ts': 'the message box',
    'core/src/components/composer/aparte-composer-cancel.ts': 'the message box',
    'core/src/components/composer/aparte-composer-action.ts': 'the message box',
    'core/src/components/composer/aparte-composer.ts': 'the queue',
    'core/src/components/bubble/aparte-chat-bubble.ts': 'Continue, and the versions of a message',
    'core/src/components/bubble/checkpoint-separator.ts': 'the checkpoint',
    'core/src/components/bubble/feedback-reasons.ts': 'the reasons of a feedback',
    'core/src/components/suggestions/aparte-suggestions.ts': 'the first screen',
    'core/src/components/launcher/aparte-launcher.ts': 'the header of the launcher',
    'core/src/components/viewport/aparte-chat-viewport.ts': 'the button that scrolls down',
    'plugins/approval/src/aparte-approval-mode.ts': 'the lists of the message box',
    'plugins/model-selector/src/aparte-reasoning-selector.ts': 'the lists of the message box',
    'plugins/artifacts/src/binary-file.ts': 'the artifact',
    'plugins/artifacts/src/card.ts': 'the artifact',
    'plugins/artifacts/src/panel/aparte-artifact-panel.ts': 'the artifact',
    'plugins/subagents/src/aparte-subagent-view.ts': 'the sub-agent\'s view',
    'plugins/cards/src/kit/carousel.ts': 'the cards',
    'plugins/cards/src/kit/define.ts': 'the cards',
    'plugins/cards/src/media/index.ts': 'the cards',
    'plugins/cards/src/place/index.ts': 'the cards',
    'plugins/diff/src/aparte-diff.ts': 'the diff',
    'plugins/triggers/src/aparte-triggers.ts': 'the list of commands',
};

const sources = [join(packages, 'core/src'), ...readdirSync(join(packages, 'plugins')).map((name) => join(packages, 'plugins', name, 'src'))]
    .flatMap((dir) => {
        try { return readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file)); } catch { return []; }
    })
    .map((file) => relative(packages, file).replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.ts') && !/(^|\/)(__tests__|generated)\/|\.test\.ts$/.test(file));

/** What a file writes, its comments aside: an example in one is the app's own markup. */
function named(file: string): string[] {
    const code = readFileSync(join(packages, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, (note) => note.replace(/[^\n]/g, ' '))
        .replace(/(^|\s)\/\/.*$/gm, '$1')
        .replace(/\bfrom '[^']*'|\bimport\('[^']*'\)/g, '');
    return code.split('\n').flatMap((line, i) => [...line.matchAll(LEAVES)].filter((m) => !EVENTS.has(m[0])).map((m) => `${file}:${i + 1} ${m[0]}`));
}
const allowed = (file: string, list: Record<string, string>): boolean => Object.keys(list).some((at) => (at.endsWith('/') ? file.startsWith(at) : file === at));

describe('a class that leaves with the kit', () => {
    it('read every source of core and of the plugins', () => {
        expect(sources.length).toBeGreaterThan(300);
        expect(named('core/src/roles/aparte-kit.ts').length, 'the matcher finds them').toBeGreaterThan(40);
    });

    it('is written by the kit alone: ask for a role, else for `roleClass()`', () => {
        const written = sources.filter((file) => !allowed(file, THEIR_OWN) && !allowed(file, STILL_TO_DO)).flatMap(named);
        expect(written).toEqual([]);
    });

    it.each(Object.keys(STILL_TO_DO))('%s still writes one: once it does not, take it off the list', (file) => {
        expect(named(file)).not.toEqual([]);
    });

    it.each(Object.keys(THEIR_OWN))('%s still needs to', (at) => {
        expect(sources.filter((file) => (at.endsWith('/') ? file.startsWith(at) : file === at)).flatMap(named)).not.toEqual([]);
    });
});
