// @vitest-environment jsdom
/** The layer a kit floats its menus in is IN the list: drawing the rows again must not take it away. */
import { afterEach, describe, expect, it } from 'vitest';
import '../aparte-conversation-list.js';
import type { AparteConversationList } from '../aparte-conversation-list.js';
import { aparteGlobalConfig } from '../../../config/aparte-config.js';
import { aparteKit } from '../../../../../../packages/plugins/kit/src/kit.js';
import { defineKit } from '../../../kit.js';
import type { RoleSlot } from '../../../roles/index.js';

afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.setKit(aparteKit); });

describe('<aparte-conversation-list> drawn again', () => {
    it('keeps the layer, through new rows, a wait and its end', () => {
        const slots: RoleSlot[] = [];
        aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 't', roles: { menu: (_box, _props, slot) => { slots.push(slot); slot.ready(); return { update() { slot.ready(); }, destroy() {} }; } } }));
        const el = document.createElement('aparte-conversation-list') as AparteConversationList;
        document.body.append(el);
        el.conversations = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
        const layer = slots.at(-1)!.layer;
        expect(layer.parentElement).toBe(el);
        el.conversations = [{ id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
        expect(layer.isConnected).toBe(true);
        expect(el.querySelectorAll('[data-conv-id]')).toHaveLength(2);
        expect(el.querySelectorAll('[data-aparte-layer]')).toHaveLength(1);
    });
});
