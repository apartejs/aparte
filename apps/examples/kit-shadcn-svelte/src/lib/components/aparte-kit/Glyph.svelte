<script lang="ts">
	import { useRoleSlot } from '@aparte/svelte/kit';
	import { icons } from './icons.js';

	let { name }: { name: string | null } = $props();
	const slot = useRoleSlot();
	const Icon = $derived(name ? icons[name] : undefined);
</script>

{#if Icon}<Icon aria-hidden="true" class={name === 'loading' ? 'animate-spin' : undefined} />
{:else if name}<span aria-hidden="true" class="contents [&_svg]:size-4">
		{@html slot.icon(name)}
	</span>{/if}
