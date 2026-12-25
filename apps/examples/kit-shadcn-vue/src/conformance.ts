/** The page the conformance suite drives. No wrapper is around: the kit draws in an application of its own. */
import { h, type FunctionalComponent } from 'vue';
import '@aparte/core';
import '@aparte/core/styles.css';
import { defineKit, type KitProps } from '@aparte/vue/kit';
import { aparteKit, chatRoles } from '@/components/aparte-kit';
import { startConformance } from '../../../../e2e/kit/harness';
import Faulty from './Faulty.vue';
import { myKit } from './start/my-kit';
import './assets/index.css';
import './app.css';

/** A component that throws is a real one of Vue. */
const faulty = (when: 'mount' | 'update' | 'click') => {
    const button: FunctionalComponent<KitProps['button']> = (_, { attrs }) => h(Faulty, { when, props: { ...attrs } as unknown as KitProps['button'] });
    return defineKit({ contract: 1, name: `faulty at its ${when}`, roles: { ...chatRoles, button } });
};
// `?start`: the kit a reader starts theirs from, instead of this app's.
startConformance(location.search.includes('start') ? myKit : aparteKit, { faulty });
