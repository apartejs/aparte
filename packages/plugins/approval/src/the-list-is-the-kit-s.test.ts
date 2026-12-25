/** The switch between the modes is a list the chat's kit draws: told what changes, never made again. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig, type AparteKit } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import { kit, seen, turn } from '../../../core/src/roles/__tests__/fake-kit.js';
import { setupApproval } from './approval.js';
import './aparte-approval-mode.js';
import type { AparteApprovalMode } from './aparte-approval-mode.js';

const classify = { read: ['read_file'], write: ['write_file'], exec: ['run_command'] };
let own: AparteKit | null | undefined;
beforeEach(() => { own = aparteGlobalConfig.getKit(); });
afterEach(async () => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(own ?? null);
    await turn(150);
    expect(mountedRoles().stray).toEqual([]);
});
const mount = (parent: Element = document.body): AparteApprovalMode => parent.appendChild(document.createElement('aparte-approval-mode')) as AparteApprovalMode;

describe('the list of the modes', () => {
    it('stays open through another language, other labels and a setting that is not its own', async () => {
        const approval = setupApproval({ classify, mode: 'ask' }, aparteGlobalConfig);
        const el = mount();
        const list = el.querySelector('aparte-select') as HTMLElement & { open: boolean };
        list.open = true;
        aparteGlobalConfig.extendLocale({ approvalModeLabel: "Mode d'accord" });
        el.labels = { ask: 'Demander' };
        aparteGlobalConfig.setBubbleActions({ copy: true });
        approval.setMode('plan');
        await turn();
        expect(el.querySelector('aparte-select')).toBe(list);
        expect(list.open).toBe(true);
        expect(list.getAttribute('aria-label')).toBe("Mode d'accord");
        expect(list.getAttribute('value')).toBe('plan');
        aparteGlobalConfig.resetLocale();
    });

    it('drawn by a component, it is told the mode; one that does not exist is put back', () => {
        setupApproval({ classify, mode: 'ask' }, aparteGlobalConfig);
        aparteGlobalConfig.setKit(kit());
        const composer = document.body.appendChild(document.createElement('aparte-composer'));
        const el = mount(composer);
        const drawn = seen['select']!;
        expect(drawn.props).toMatchObject({ value: 'ask', hideLabel: true, emphasis: 'quiet', search: null, disabled: false });
        expect(drawn.props['groups'][0]).toMatchObject({ label: null });
        drawn.props['onValue']('auto');
        expect(el.mode).toBe('auto');
        expect(drawn.props['value']).toBe('auto');
        const told = drawn.updates;
        drawn.props['onValue']('nobody-has-this');
        expect(el.mode).toBe('auto');
        expect(drawn.updates, 'what it shows is said again').toBe(told + 1);
        expect(drawn.props['value']).toBe('auto');
    });

    it('gives its place back when it leaves, and asks for it again when it comes back', async () => {
        const approval = setupApproval({ classify, mode: 'ask' }, aparteGlobalConfig);
        const el = mount();
        el.remove();
        await turn(150);
        expect(mountedRoles().live).toBe(0);
        approval.setMode('auto');
        document.body.append(el);
        expect(el.querySelector('aparte-select')!.getAttribute('value')).toBe('auto');
    });
});
