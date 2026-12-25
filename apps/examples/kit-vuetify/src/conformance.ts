/**
 * The page the conformance suite drives. The roles are drawn in an app with Vuetify that lends its
 * place on the whole page, as a wrapper does; a component that throws is a real one of Vue.
 */
import { createApp, defineComponent, getCurrentInstance, h } from 'vue';
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import { defineKit } from '@aparte/vue/kit';
import { startConformance, type FaultMoment } from '../../../../e2e/kit/harness';
import { leaveOutlet } from '../../../../packages/wrappers/vue/src/internal/outlet';
import { chatRoles, vuetifyKit } from './kit/aparte-kit';
import { materialIcons } from './kit/look';
import { vuetify } from './vuetify';
import './app.css';

const faulty = (when: FaultMoment) => defineKit({
    contract: 1, name: `faulty at its ${when}`,
    roles: { ...chatRoles, button: defineComponent({
        inheritAttrs: false,
        setup(_, { attrs }) {
            if (when === 'mount') throw new Error('faulty at its mount');
            return () => {
                if (when === 'update' && String(attrs['label']).endsWith('two')) throw new Error('faulty at its update');
                return h(chatRoles.button, { ...attrs, ...(when === 'click' ? { onAct: () => { throw new Error('faulty at a click'); } } : {}) } as never);
            };
        },
    }) },
});

const Lend = defineComponent({ setup() { leaveOutlet(document.body, getCurrentInstance()); return () => null; } });
createApp(Lend).use(vuetify).mount(document.body.appendChild(document.createElement('div')));
aparteGlobalConfig.setIconProvider(materialIcons);
startConformance(vuetifyKit, { faulty });
