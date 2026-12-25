/**
 * A closable view's Close is drawn by the chat's kit: the browser's button, aparté's own look, or
 * an app's library. It is there while the view is closable and given back when it is not, and a
 * view beside a chat with a config of its own wears the kit of that chat.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { AparteConfig, aparteGlobalConfig, attachConfig, type AparteKit } from '@aparte/core';
import '../index.js';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { byName, namesOf, nothingLeft } from '../../../../core/src/__tests__/role-hooks.js';
import { mountedRoles } from '../../../../core/src/kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';

const KITS: Record<string, () => AparteKit | null> = { 'the browser\'s button': () => null, 'aparté\'s look': () => aparteKit, 'a library': () => libraryKit() };
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    document.body.replaceChildren();
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
});

describe.each(Object.entries(KITS))('Close drawn by %s', (_name, kit) => {
    it('says it closes, once, and is there while the view is closable', () => {
        aparteGlobalConfig.setKit(kit());
        const before = mountedRoles().live;
        const view = document.createElement('aparte-subagent-view');
        document.body.append(view);
        expect(namesOf(view, 'button')).toEqual([]);
        view.setAttribute('closable', '');
        let closed = 0;
        view.addEventListener('aparte-subagent-view-close', () => closed++);
        const close = byName(view, 'button', 'Close');
        close.click();
        expect(closed).toBe(1);
        aparteGlobalConfig.extendLocale({ tag: 'fr' });
        expect(byName(view, 'button', 'Fermer')).toBe(close);
        view.removeAttribute('closable');
        expect(namesOf(view, 'button')).toEqual([]);
        expect(mountedRoles().live).toBe(before);
        nothingLeft();
    });

    it('goes with the view, and comes back with it', async () => {
        aparteGlobalConfig.setKit(kit());
        const before = mountedRoles().live;
        const view = document.createElement('aparte-subagent-view');
        view.setAttribute('closable', '');
        document.body.append(view);
        view.remove();
        await turn();
        expect(mountedRoles().live).toBe(before);
        document.body.append(view);
        expect(byName(view, 'button', 'Close')).toBeTruthy();
    });
});

it('beside a chat with a config of its own, it wears the kit of that chat, and the page\'s once it reads no chat', async () => {
    const own = new AparteConfig();
    own.setKit(libraryKit());
    const chat = document.createElement('div');
    chat.id = 'one';
    attachConfig(chat, own);
    const view = document.createElement('aparte-subagent-view');
    view.setAttribute('closable', '');
    view.setAttribute('for', 'one');
    document.body.append(chat, view);
    expect(byName(view, 'button', 'Close').tagName).toBe('DIV');
    view.removeAttribute('for');
    await turn();
    expect(byName(view, 'button', 'Close').tagName).toBe('BUTTON');
    // What a wrapper gives: an object that reads the messages, and names its element.
    view.chat = { getMessages: () => [], getElement: () => chat } as never;
    await turn();
    expect(byName(view, 'button', 'Close').tagName).toBe('DIV');
});
