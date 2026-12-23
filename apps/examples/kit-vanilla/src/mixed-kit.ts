/**
 * Half a kit of classes, half a kit of components: the browser draws the buttons, fields, choices
 * and tabs with a class table of the app, and the vanilla kit mounts what the browser draws badly.
 */
import { defineKit, type AparteKit } from '@aparte/core/kit';
import { vanillaKit } from './vanilla-kit';

export function mixedKit(): AparteKit {
    const { menu, dialog, select } = vanillaKit().roles;
    return defineKit({
        contract: 1,
        name: 'mixed',
        roles: {
            button: { root: 'mk-btn' },
            actions: { root: 'mk-row', item: 'mk-btn' },
            field: { input: 'mk-input' },
            choice: { option: 'mk-option' },
            tabs: { tab: 'mk-btn' },
            menu, dialog, select,
        },
    });
}
