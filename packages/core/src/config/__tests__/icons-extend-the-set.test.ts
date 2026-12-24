// @vitest-environment jsdom
/**
 * `registerIcons` adds to the icon set, and a name core does not draw is reachable.
 *
 * `setIconProvider` replaces the whole set, so a plugin's icons and the app's could not both be
 * registered; and the complete provider the components read listed core's names only, so an
 * action keyed on `share` found nothing even when the app's provider drew one — a new icon was
 * reachable only as raw markup.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../../components/bubble/aparte-chat-bubble.js';
import '../../components/composer/aparte-composer-action.js';
import '../../primitives/icon/aparte-icon.js';
import { aparteGlobalConfig } from '../index.js';

const SHARE = '<svg data-icon="share"></svg>';
const COPY = '<svg data-icon="my-copy"></svg>';

// A name an app merges in, as `registerIcons`' documentation says to: only the configs it was
// registered on draw it, so the type must leave it optional.
declare module '../icon-provider.js' {
    interface AparteIconProvider {
        mergedForTheTypeTest?: () => string;
    }
}

afterEach(() => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('registerIcons', () => {
    it("adds to the provider's set instead of replacing it", () => {
        aparteGlobalConfig.setIconProvider({ copy: () => COPY });
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        expect(aparteGlobalConfig.getIcon('copy')).toBe(COPY);
        expect(aparteGlobalConfig.getIcon('share')).toBe(SHARE);
    });

    it("redraws one of core's names and leaves the others to core", () => {
        const coreCopy = aparteGlobalConfig.getIcon('copy');
        aparteGlobalConfig.registerIcons({ send: () => SHARE });
        expect(aparteGlobalConfig.getIcon('send')).toBe(SHARE);
        expect(aparteGlobalConfig.getIcon('copy')).toBe(coreCopy);
    });

    it('notifies, so what is on screen redraws', () => {
        let notified = 0;
        const off = aparteGlobalConfig.subscribe(() => { notified++; });
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        off();
        expect(notified).toBe(1);
    });

    it('is replaced with the rest by a later setIconProvider', () => {
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        aparteGlobalConfig.setIconProvider({ copy: () => COPY });
        const share: string | undefined = aparteGlobalConfig.getIcon('share');
        expect(share).toBeUndefined();
    });

    it('keeps one layer however often it is called, so a lookup does not walk a growing chain', () => {
        // A plugin registering its icons on each mount, or a hot reload, calls it again and again.
        const provider = { copy: () => COPY };
        aparteGlobalConfig.setIconProvider(provider);
        for (let i = 0; i < 50; i++) aparteGlobalConfig.registerIcons({ [`icon${i}`]: () => SHARE, share: () => `<svg data-n="${i}"></svg>` });
        let layers = 0;
        for (let o = (aparteGlobalConfig as unknown as { _iconProvider: object | null })._iconProvider; o && o !== provider; o = Object.getPrototypeOf(o)) layers++;
        expect(layers).toBe(1);
        expect(aparteGlobalConfig.getIcon('copy')).toBe(COPY);
        expect(aparteGlobalConfig.getIcon('icon0')).toBe(SHARE);
        expect(aparteGlobalConfig.getIcon('share'), 'the last drawing of a name wins').toBe('<svg data-n="49"></svg>');
    });

    it('types a merged name as possibly absent, and a core name as always drawn', () => {
        const merged = aparteGlobalConfig.getIcon('mergedForTheTypeTest');
        // @ts-expect-error — nothing registered it on this config: it may be undefined.
        const asString: string = merged;
        expect(asString).toBeUndefined();
        const copy: string = aparteGlobalConfig.getIcon('copy');
        expect(copy).toContain('<svg');
    });
});

describe('a name core does not draw', () => {
    it("reaches a bubble action's icon", () => {
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        aparteGlobalConfig.registerAction({ id: 'share', icon: 'share', label: 'Share', zones: ['bubble'] });
        const bubble = document.createElement('aparte-chat-bubble');
        bubble.setAttribute('message-id', 'm1');
        bubble.setAttribute('data-role', 'assistant');
        document.body.appendChild(bubble);
        expect(bubble.querySelector('.aparte-action-custom svg[data-icon="share"]')).not.toBeNull();
    });

    it("reaches a bubble action from the app's own provider too", () => {
        aparteGlobalConfig.setIconProvider({ share: () => SHARE } as Parameters<typeof aparteGlobalConfig.setIconProvider>[0]);
        aparteGlobalConfig.registerAction({ id: 'share', icon: 'share', label: 'Share', zones: ['bubble'] });
        const bubble = document.createElement('aparte-chat-bubble');
        bubble.setAttribute('message-id', 'm1');
        document.body.appendChild(bubble);
        expect(bubble.querySelector('.aparte-action-custom svg[data-icon="share"]')).not.toBeNull();
    });

    it('reaches <aparte-composer-action icon> and <aparte-icon name>', () => {
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        document.body.innerHTML = '<aparte-composer-action icon="share" label="Share"></aparte-composer-action><aparte-icon name="share"></aparte-icon>';
        expect(document.querySelector('aparte-composer-action button')?.innerHTML).toContain('data-icon="share"');
        expect(document.querySelector('aparte-icon')?.innerHTML).toContain('data-icon="share"');
    });

    it('stays undefined when nothing draws it', () => {
        expect(aparteGlobalConfig.getIcon('rocket')).toBeUndefined();
    });

    it("is never one of the object's own methods", () => {
        expect(aparteGlobalConfig.getIcon('constructor'), 'with no provider').toBeUndefined();
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        expect(aparteGlobalConfig.getIcon('toString'), 'with one').toBeUndefined();
        document.body.innerHTML = '<aparte-icon name="constructor"></aparte-icon>';
        expect(document.querySelector('aparte-icon')!.innerHTML).toBe('');
    });
});

/*
 * A provider may be a class: `AparteIconProvider` is an interface, and methods on a prototype
 * satisfy it. The own-name guard made `getIcon` skip them (core's glyph drawn beside the
 * provider's in one bubble), and `registerIcons` spread the provider into a plain object,
 * which keeps own properties only — every glyph the class drew was lost.
 */
describe('a provider written as a class', () => {
    class Icons {
        copy(): string { return COPY; }
        extra(): string { return '<svg data-icon="extra"></svg>'; }
    }

    it('is read through getIcon, and keeps its glyphs when names are registered beside it', () => {
        aparteGlobalConfig.setIconProvider(new Icons() as never);
        expect(aparteGlobalConfig.getIcon('copy')).toBe(COPY);
        aparteGlobalConfig.registerIcons({ share: () => SHARE });
        expect(aparteGlobalConfig.getIcon('copy'), 'the class glyph survives the merge').toBe(COPY);
        expect(aparteGlobalConfig.getIcon('share')).toBe(SHARE);
        expect(aparteGlobalConfig.getIconProvider().copy()).toBe(COPY);
        expect((aparteGlobalConfig.getIconProvider() as unknown as Record<string, () => string>).extra?.(), 'a name core does not draw, from the class').toBe('<svg data-icon="extra"></svg>');
    });

    it('still answers nothing for a name only Object.prototype has', () => {
        aparteGlobalConfig.setIconProvider(new Icons() as never);
        expect(aparteGlobalConfig.getIcon('toString')).toBeUndefined();
        expect(aparteGlobalConfig.getIcon('constructor')).toBeUndefined();
    });
});
