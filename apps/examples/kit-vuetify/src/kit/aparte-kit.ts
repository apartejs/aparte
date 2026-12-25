// aparté's chat, drawn with this app's own Vuetify components. The files of this folder are yours to edit.
import { defineComponent, h, type Component } from 'vue';
import { defineKit, useRoleSlot } from '@aparte/vue/kit';
import { VLocaleProvider } from 'vuetify/components/VLocaleProvider';
import KitActions from './KitActions.vue';
import KitButton from './KitButton.vue';
import KitChoice from './KitChoice.vue';
import KitDialog from './KitDialog.vue';
import KitField from './KitField.vue';
import KitMenu from './KitMenu.vue';
import KitSelect from './KitSelect.vue';
import KitTabs from './KitTabs.vue';
import './aparte-kit.css';

/** In the chat's reading direction, which Vuetify takes from the app, not from the page. */
const turned = (role: Component): Component =>
    defineComponent({
        inheritAttrs: false,
        setup(_, { attrs }) {
            const slot = useRoleSlot();
            return () =>
                h(VLocaleProvider, { rtl: slot.dir === 'rtl', style: 'display: contents' }, () => h(role, attrs));
        },
    });
export const chatRoles = {
    button: turned(KitButton),
    actions: turned(KitActions),
    menu: turned(KitMenu),
    dialog: turned(KitDialog),
    field: turned(KitField),
    choice: turned(KitChoice),
    select: turned(KitSelect),
    tabs: turned(KitTabs),
};
/** `chatRoles` is for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const vuetifyKit = defineKit({
    contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
    name: 'vuetify',
    roles: chatRoles,
});
