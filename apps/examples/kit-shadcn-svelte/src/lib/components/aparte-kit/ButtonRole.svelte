<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';
	import Act from './Act.svelte';
	import Level from './Level.svelte';

	let { onAct, ...look }: KitProps<'button'> = $props();
</script>

<Level><Act {...look} act={() => onAct()} data-aparte-part="root" /></Level>
