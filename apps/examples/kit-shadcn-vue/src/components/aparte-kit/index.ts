// aparté's chat, drawn with this app's own shadcn-vue components. The folder is yours to edit.
import { defineKit } from '@aparte/vue/kit'
import { buttonVariants } from '@/components/ui/button'
import ActionsRole from './ActionsRole.vue'
import ButtonRole from './ButtonRole.vue'
import ChoiceRole from './ChoiceRole.vue'
import DialogRole from './DialogRole.vue'
import FieldRole from './FieldRole.vue'
import MenuRole from './MenuRole.vue'
import SelectRole from './SelectRole.vue'
import TabsRole from './TabsRole.vue'
import { look, sized } from './look'
import './aparte-kit.css'

/** The roles, for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const chatRoles = {
  button: ButtonRole,
  actions: ActionsRole,
  menu: MenuRole,
  dialog: DialogRole,
  field: FieldRole,
  choice: ChoiceRole,
  select: SelectRole,
  tabs: TabsRole,
}

export const aparteKit = defineKit({
  contract: 1, // the contract these FILES were written for: do not raise it without taking the new ones
  name: 'shadcn-vue',
  roles: chatRoles,
  // The few buttons the chat keeps drawing itself, the copy button of a code block among them.
  classes: {
    button: {
      root: (p) =>
        buttonVariants({
          variant: look(p.tone, p.emphasis),
          size: sized(p.size, p.iconOnly && !!p.icon),
        }),
    },
  },
})
