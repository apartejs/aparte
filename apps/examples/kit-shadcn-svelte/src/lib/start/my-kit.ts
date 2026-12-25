/**
 * A kit of your own, to start from: three roles, drawn by plain elements. Put your components where an arrow is and keep
 * the rest, which is what the chat counts on. The five other roles are the browser's elements until you write them.
 *
 *     aparteGlobalConfig.setKit(myKit)
 *     console.table(await checkKit(myKit))    what is still missing
 */
import { defineKit } from '@aparte/svelte/kit';
import MyButton from './MyButton.svelte';
import MyDialog from './MyDialog.svelte';
import MyField from './MyField.svelte';

export const myKit = defineKit({
	contract: 1, // the contract this file was written for: a number, not an import
	name: 'mine',
	roles: { button: MyButton, field: MyField, dialog: MyDialog }
});
