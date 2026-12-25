<script lang="ts">
	import { Toolbar } from 'bits-ui';
	import type { KitProps } from '@aparte/svelte/kit';
	import Act from './Act.svelte';
	import Level from './Level.svelte';
	import MenuRoot from './MenuRoot.svelte';

	let { label, size, items, onAct }: KitProps<'actions'> = $props();
	const off = $derived(
		items
			.filter((i) => i.disabled)
			.map((i) => i.id)
			.join()
	);
</script>

<Level>
	<!-- Bits leaves the tab stop on a button that is off, and the keyboard no longer gets in: the row is made again. -->
	{#key off}
		<Toolbar.Root loop aria-label={label} class="flex items-center gap-0.5">
			{#each items as { id, menu, disabled, ...look } (id)}
				<Toolbar.Button {disabled} data-aparte-part={id}>
					{#snippet child({ props: tool })}
						{#if menu}
							<MenuRoot {menu} rest={tool}>
								{#snippet trigger(props)}<Act {...props} {...look} {disabled} {size} />{/snippet}
							</MenuRoot>
						{:else}<Act {...tool} {...look} {disabled} {size} tip act={() => onAct(id)} />{/if}
					{/snippet}
				</Toolbar.Button>
			{/each}
		</Toolbar.Root>
	{/key}
</Level>
