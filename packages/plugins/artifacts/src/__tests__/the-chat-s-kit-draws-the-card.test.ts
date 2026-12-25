/**
 * The buttons and the tabs of a document are drawn by the chat's kit: the browser's elements,
 * aparté's own look, or an app's library. Whoever draws them, a preview runs on a person's choice
 * alone, a document being written asks for nothing again and again, and a card that leaves gives
 * back what it asked for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig, AparteConfig, attachConfig, getSegmentRenderer, type AparteKit, type AparteMessage } from '@aparte/core';
import { libraryKit, mounts } from '../../../../core/src/__tests__/library-kit.js';
import { byName, namesOf, nothingLeft } from '../../../../core/src/__tests__/role-hooks.js';
import { mountedRoles } from '../../../../core/src/kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import { resetBinaryArtifacts } from '../binary-file.js';
import { setupArtifacts } from '../index.js';
import '../panel.js';
import type { ArtifactDocument } from '../index.js';

const KITS: Record<string, () => AparteKit | null> = { 'the browser\'s elements': () => null, 'aparté\'s look': () => aparteKit, 'a library': () => libraryKit() };
const PAGE = { id: 'a1', type: 'artifact', artifactType: 'html', mimeType: 'text/html', title: 'Page', content: '<p>hi</p>', isStreaming: false };
const off = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true;

/** What a test leaves in the page goes as a bubble takes it down. */
const leaving = new Set<() => void>();
let pages = 0;
/** A document of its own each time: a preview somebody opened is remembered, and opens again. */
const page = (): typeof PAGE => ({ ...PAGE, id: `a${++pages}` });

function mount(segment: Record<string, unknown> = page()): { card: HTMLElement; update(next: Record<string, unknown>): void; leave(): void } {
    const renderer = getSegmentRenderer('artifact')!;
    const host = document.createElement('div');
    host.innerHTML = renderer.render(segment as never) as string;
    document.body.append(host);
    const card = host.firstElementChild as HTMLElement;
    renderer.setup?.(card, segment as never);
    const leave = (): void => { leaving.delete(leave); renderer.cleanup?.(card, segment as never); host.remove(); };
    leaving.add(leave);
    return { card, update: (next) => renderer.update!(card, { ...segment, ...next } as never), leave };
}

let teardown = (): void => {};
beforeEach(() => { for (const role of Object.keys(mounts)) delete mounts[role]; });
afterEach(() => {
    for (const leave of [...leaving]) leave();
    teardown();
    vi.useRealTimers();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
    resetBinaryArtifacts();
});

describe.each(Object.entries(KITS))('a document drawn by %s', (_name, kit) => {
    beforeEach(() => {
        aparteGlobalConfig.setKit(kit());
        teardown = setupArtifacts({ open: true });
    });

    it('offers its buttons and its tabs, and runs its preview on a choice alone', () => {
        const { card } = mount();
        expect(namesOf(card, 'button')).toEqual(['Copy', 'Download', 'Open']);
        expect(namesOf(card, 'tab')).toEqual(['Code', 'Preview']);
        expect(card.querySelector('iframe')).toBeNull();
        byName(card, 'tab', 'Preview').click();
        expect(card.querySelectorAll('iframe')).toHaveLength(1);
        const frame = card.querySelector('iframe');
        byName(card, 'tab', 'Code').click();
        byName(card, 'tab', 'Preview').click();
        expect(card.querySelector('iframe'), 'a tab chosen again runs nothing again').toBe(frame);
        // Each tab names a pane of this card.
        for (const tab of card.querySelectorAll('[role="tab"]')) expect(card.querySelector(`#${tab.getAttribute('aria-controls')}`)!.getAttribute('aria-labelledby')).toBe(tab.id);
    });

    it('while it is written only Copy and Code can be pressed, and nothing is asked again for each word', () => {
        const { card, update } = mount({ ...page(), content: '<p>', isStreaming: true });
        const pressed = (role: 'button' | 'tab') => namesOf(card, role).filter((name) => !off(byName(card, role, name)));
        expect(pressed('button')).toEqual(['Copy']);
        expect(pressed('tab')).toEqual(['Code']);
        const parts = ['Copy', 'Download', 'Open'].map((name) => byName(card, 'button', name));
        const made = { ...mounts };
        const changes: MutationRecord[] = [];
        const watch = new MutationObserver((records) => { changes.push(...records); });
        for (const box of card.querySelectorAll('.aparte-art-card__actions, .aparte-art-card__tabs')) watch.observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
        for (let i = 0; i < 200; i++) update({ content: `<p>${'word '.repeat(i)}` });
        expect([...changes, ...watch.takeRecords()]).toEqual([]);
        watch.disconnect();
        update({ isStreaming: false });
        expect(pressed('button')).toEqual(['Copy', 'Download', 'Open']);
        expect(pressed('tab')).toEqual(['Code', 'Preview']);
        expect(['Copy', 'Download', 'Open'].map((name) => byName(card, 'button', name))).toEqual(parts);
        expect(mounts).toEqual(made);
    });

    it('says a copy was made, then offers it again', () => {
        vi.useFakeTimers();
        const { card } = mount();
        const copy = byName(card, 'button', 'Copy');
        copy.focus();
        copy.click();
        expect(byName(card, 'button', 'Copied!')).toBe(copy);
        vi.advanceTimersByTime(2000);
        expect(byName(card, 'button', 'Copy')).toBe(copy);
        expect(document.activeElement).toBe(copy);
    });

    it('follows a language switch, the tab somebody chose and its preview kept', () => {
        const { card } = mount();
        byName(card, 'tab', 'Preview').click();
        const frame = card.querySelector('iframe');
        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), copy: 'Copier', preview: 'Aperçu' });
        getSegmentRenderer('artifact')!.relabel?.(card, PAGE as never);
        expect(namesOf(card, 'button')[0]).toBe('Copier');
        expect(byName(card, 'tab', 'Aperçu').getAttribute('aria-selected')).toBe('true');
        expect(card.querySelector('iframe')).toBe(frame);
    });

    it('gives back what it asked for when it is drawn again, and when it leaves', () => {
        const before = mountedRoles().live;
        const first = mount();
        expect(mountedRoles().live).toBe(before + 2);
        first.leave();
        const again = mount();
        expect(mountedRoles().live).toBe(before + 2);
        again.leave();
        expect(mountedRoles().live).toBe(before);
        nothingLeft();
    });

    it('a file is downloaded from one button, once it is made', async () => {
        teardown();
        let make = (_: unknown): void => {};
        teardown = setupArtifacts({ onBinary: () => new Promise((done) => { make = done as never; }) });
        const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        URL.createObjectURL = () => 'blob:probe';
        URL.revokeObjectURL = () => {};
        const { card, leave } = mount({ id: 'f1', type: 'artifact', artifactType: 'pdf', mimeType: 'application/pdf', title: 'Report', content: 'code', isStreaming: false });
        expect(off(byName(card, 'button', 'Download'))).toBe(true);
        byName(card, 'button', 'Download').click();
        expect(saved).not.toHaveBeenCalled();
        make({ buffer: 'x', mime: 'application/pdf', filename: 'report.pdf', previewHtml: '<div class="aparte-art-file__btn">not one of ours</div>' });
        await vi.waitFor(() => expect(card.getAttribute('data-state')).toBe('ready'));
        expect(off(byName(card, 'button', 'Download'))).toBe(false);
        byName(card, 'button', 'Download').click();
        expect(saved).toHaveBeenCalledTimes(1);
        saved.mockRestore();
        leave();
        nothingLeft();
        expect(mountedRoles().live).toBe(0);
    });
});

describe.each(Object.entries(KITS))('the panel drawn by %s', (_name, kit) => {
    const version = (index: number) => ({ documentId: 'd', index, author: 'model' as const, messageId: 'm', segmentId: `s${index}`, mimeType: 'text/html', artifactType: 'html', content: `<p>${index}</p>` });
    const documents = (): ArtifactDocument[] => [{ id: 'd', title: 'Page', versions: [version(1), version(2)], latest: version(2) }];
    beforeEach(() => {
        aparteGlobalConfig.setKit(kit());
        teardown = setupArtifacts();
    });

    it('walks the versions, and the focus stays in it when the last arrow goes out', () => {
        const panel = document.createElement('aparte-artifact-panel');
        document.body.append(panel);
        panel.documents = documents();
        expect(off(byName(panel, 'button', 'Next version'))).toBe(true);
        const back = byName(panel, 'button', 'Previous version');
        back.focus();
        back.click();
        expect(panel.shownVersion!.index).toBe(1);
        expect(off(byName(panel, 'button', 'Previous version'))).toBe(true);
        expect(off(byName(panel, 'button', 'Next version'))).toBe(false);
        expect(document.activeElement).toBe(byName(panel, 'button', 'Next version'));
    });

    it('gives back what it asked for, each version it shows and itself, and draws again when it comes back', async () => {
        const before = mountedRoles().live;
        const panel = document.createElement('aparte-artifact-panel');
        document.body.append(panel);
        panel.documents = documents();
        expect(mountedRoles().live).toBe(before + 5);
        byName(panel, 'button', 'Previous version').click();
        expect(mountedRoles().live).toBe(before + 5);
        nothingLeft();
        panel.remove();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(mountedRoles().live).toBe(before);
        document.body.append(panel);
        expect(namesOf(panel, 'button')).toEqual(expect.arrayContaining(['Previous version', 'Close', 'Copy', 'Download']));
        nothingLeft();
    });
});

describe('a panel beside a chat with a config of its own', () => {
    it('is drawn by the kit of that chat, and by the page\'s once it shows another', async () => {
        const own = new AparteConfig();
        own.setKit(libraryKit());
        teardown = setupArtifacts({}, own);
        const chat = Object.assign(document.createElement('div'), { getMessages: (): AparteMessage[] => [] });
        const other = Object.assign(document.createElement('div'), { getMessages: (): AparteMessage[] => [] });
        attachConfig(chat, own);
        const panel = document.createElement('aparte-artifact-panel');
        document.body.append(chat, other, panel);
        expect(byName(panel, 'button', 'Close').tagName).toBe('BUTTON');
        panel.chat = chat;
        await Promise.resolve();
        expect(byName(panel, 'button', 'Close').tagName).toBe('DIV');
        panel.chat = other;
        await Promise.resolve();
        expect(byName(panel, 'button', 'Close').tagName).toBe('BUTTON');
    });

    it('goes back to the page\'s once it shows no chat, and wears the chat a wrapper\'s handle stands for', async () => {
        const own = new AparteConfig();
        own.setKit(libraryKit());
        const chat = Object.assign(document.createElement('div'), { getMessages: (): AparteMessage[] => [] });
        chat.id = 'chat';
        attachConfig(chat, own);
        const panel = document.createElement('aparte-artifact-panel');
        document.body.append(chat, panel);
        const drawnBy = async (): Promise<string> => { await Promise.resolve(); return byName(panel, 'button', 'Close').tagName; };
        panel.setAttribute('for', 'chat');
        expect(await drawnBy()).toBe('DIV');
        panel.removeAttribute('for');
        expect(await drawnBy()).toBe('BUTTON');
        // What a wrapper gives: an object that reads the messages, and names its element.
        panel.chat = { getMessages: () => [], getElement: () => chat } as never;
        expect(await drawnBy()).toBe('DIV');
        panel.chat = { getMessages: () => [] };
        expect(await drawnBy()).toBe('BUTTON');
    });

    it('keeps the config the app gave the panel itself', () => {
        const own = new AparteConfig();
        const panels = new AparteConfig();
        panels.setKit(libraryKit());
        const chat = Object.assign(document.createElement('div'), { getMessages: (): AparteMessage[] => [] });
        attachConfig(chat, own);
        const panel = document.createElement('aparte-artifact-panel');
        attachConfig(panel, panels);
        document.body.append(chat, panel);
        panel.chat = chat;
        expect(byName(panel, 'button', 'Close').tagName).toBe('DIV');
    });
});
