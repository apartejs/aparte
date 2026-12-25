<script lang="ts">
	// What every role stands in. What floats goes in aparté's layer, in the direction of the chat.
	import type { Snippet } from 'svelte';
	import { BitsConfig } from 'bits-ui';
	import { useRoleSlot } from '@aparte/svelte/kit';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';

	let { children }: { children: Snippet } = $props();
	const slot = useRoleSlot();
</script>

<BitsConfig defaultPortalTo={slot.layer} dir={slot.dir}>
	<Tooltip.Provider delayDuration={300} disableHoverableContent ignoreNonKeyboardFocus>
		{@render children()}
	</Tooltip.Provider>
</BitsConfig>
