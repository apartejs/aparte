import { defineKit } from '@aparte/angular/kit';
import { Actions, Button } from './buttons';
import { dialog } from './dialog';
import { Choice, Field, Select } from './fields';
import { Menu } from './menu';
import { providers } from './shared';
import { Tabs } from './tabs';

/** Angular Material, a role at a time: an app that wants one of its own writes `{ ...materialRoles, button }`. */
export const materialRoles = {
    button: { component: Button },
    actions: { component: Actions },
    menu: { component: Menu },
    dialog,
    field: { component: Field },
    choice: { component: Choice },
    select: { component: Select },
    tabs: { component: Tabs },
};
export { providers as materialProviders };
/** The kit, whole: `aparteGlobalConfig.setKit(materialKit)`. */
export const materialKit = defineKit({ contract: 1, name: 'angular-material', providers, roles: materialRoles });
