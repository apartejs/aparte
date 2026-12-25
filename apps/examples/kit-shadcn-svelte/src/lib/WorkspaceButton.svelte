<script lang="ts">
	import { getContext } from 'svelte';
	import type { KitProps } from '@aparte/svelte/kit';
	import { chatRoles } from '#lib/components/aparte-kit/index.js';
	import { draws } from '../../../../../e2e/kit/realchat';

	let props: KitProps<'button'> = $props();
	/** Something the app provides above the chat: no kit could read it without the wrapper. */
	const workspace = getContext<string | undefined>('workspace') ?? 'nowhere';
	$effect(() => { void { ...props }; draws.count++; });
</script>

<span class="contents" data-workspace={workspace}><chatRoles.button {...props} /></span>
