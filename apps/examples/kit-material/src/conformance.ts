/** The page the conformance suite drives. No wrapper is around: the kit draws in an application of its own. */
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { AparteKit, RoleProps } from '@aparte/core/kit';
import { defineKit, type RoleView } from '@aparte/angular/kit';
import { startConformance } from '../../../../e2e/kit/harness';
import { myKit } from './start/my-kit';
import { materialKit, materialProviders, materialRoles } from '@aparte/kit-material';

/** A component that throws is a real one of Angular: in its template, or in what its click calls. */
const faulty = (when: 'mount' | 'update' | 'click'): AparteKit => {
    @Component({
        selector: 'app-faulty',
        changeDetection: ChangeDetectionStrategy.OnPush,
        template: `<button type="button" data-aparte-part="root" (click)="click()">{{ said() }}</button>`,
    })
    class Faulty implements RoleView<'button'> {
        readonly props = input.required<RoleProps<HTMLElement>['button']>();
        protected said(): string {
            const { label } = this.props();
            if (when === 'mount' || (when === 'update' && label.endsWith('two'))) throw new Error(`faulty at its ${when}`);
            return label;
        }
        protected click(): void {
            if (when === 'click') throw new Error('faulty at a click');
            this.props().onAct();
        }
    }
    return defineKit({
        contract: 1, name: `faulty at its ${when}`, providers: materialProviders, roles: { ...materialRoles, button: { component: Faulty } },
    });
};
// `?start`: the kit a reader starts theirs from, instead of this app's.
startConformance(location.search.includes('start') ? myKit : materialKit, { faulty });
