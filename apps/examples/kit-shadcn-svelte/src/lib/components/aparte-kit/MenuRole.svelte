<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';
	import Act from './Act.svelte';
	import Level from './Level.svelte';
	import MenuRoot from './MenuRoot.svelte';

	let { trigger: button, at, label, ...menu }: KitProps<'menu'> = $props();
</script>

<Level>
	{#if button}
		<MenuRoot {menu} rest={{ 'data-aparte-part': 'trigger' }}>
			{#snippet trigger(props)}<Act {...props} {...button} />{/snippet}
		</MenuRoot>
	{:else}<MenuRoot {menu} {at} {label} />{/if}
</Level>
