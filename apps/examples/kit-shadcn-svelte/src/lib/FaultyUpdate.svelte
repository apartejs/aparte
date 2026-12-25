<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';
	import Faulty from './Faulty.svelte';

	let props: KitProps<'button'> = $props();
</script>

<Faulty {...props} when="update" />
