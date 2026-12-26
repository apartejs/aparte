// aparté's chat, drawn with this app's own shadcn-svelte components. The folder is yours to edit.
import { defineKit } from '@aparte/svelte/kit';
import { buttonVariants } from '#lib/components/ui/button/index.js';
import { cn } from '#lib/utils.js';
import ActionsRole from './ActionsRole.svelte';
import ButtonRole from './ButtonRole.svelte';
import ChoiceRole from './ChoiceRole.svelte';
import DialogRole from './DialogRole.svelte';
import FieldRole from './FieldRole.svelte';
import MenuRole from './MenuRole.svelte';
import SelectRole from './SelectRole.svelte';
import TabsRole from './TabsRole.svelte';
import { look, sized } from './look.js';
import './aparte-kit.css';

/** The roles, for a file of yours: defineKit({ contract: 1, name: 'mine', roles: { ...chatRoles, button: MyButton } }) */
export const chatRoles = {
	button: ButtonRole,
	actions: ActionsRole,
	menu: MenuRole,
	dialog: DialogRole,
	field: FieldRole,
	choice: ChoiceRole,
	select: SelectRole,
	tabs: TabsRole
};

export const aparteKit = defineKit({
	contract: 1, // the contract these FILES were written for: do not raise it without taking the new ones
	name: 'shadcn-svelte',
	roles: chatRoles,
	// The few buttons the chat keeps drawing itself, the copy button of a code block among them.
	classes: {
		button: {
			// `cn`, as shadcn's own Button: of two classes for one thing, a border's colour, the last wins.
			root: (p) =>
				cn(
					buttonVariants({
						variant: look(p.tone, p.emphasis),
						size: sized(p.size, p.iconOnly && !!p.icon)
					})
				)
		}
	}
});
