<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import type { KitProps } from '@aparte/svelte/kit';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import Level from './Level.svelte';

	let { label, value, items, doneLabel, onValue }: KitProps<'tabs'> = $props();
</script>

<Level>
	<Tabs.Root bind:value={() => value, (next) => onValue(next)}>
		<Tabs.List aria-label={label}>
			{#each items as i (i.id)}
				<Tabs.Trigger id={i.tabId} value={i.id} disabled={i.disabled} data-aparte-part={i.id}>
					<!-- The panels are the chat's, and Bits knows none: `aria-controls` is written after its own. -->
					{#snippet child({ props })}
						<button {...props} aria-controls={i.panelId}>
							{#if i.done}<Check aria-hidden="true" />{/if}{i.label}{#if i.done && doneLabel}<span
									class="sr-only"
								>
									, {doneLabel}
								</span>{/if}
						</button>
					{/snippet}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
	</Tabs.Root>
</Level>
