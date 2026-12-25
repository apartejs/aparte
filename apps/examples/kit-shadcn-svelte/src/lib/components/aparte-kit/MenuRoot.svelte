<script lang="ts">
	// The menu of a button (`trigger`), or of a point of the page.
	import type { Snippet } from 'svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import type { MenuBody, Point } from '@aparte/core/kit';
	import * as Menu from '#lib/components/ui/dropdown-menu/index.js';
	import Entries from './Entries.svelte';
	import { onEscape } from './look.js';

	interface Props {
		menu: MenuBody;
		at?: Point | null;
		label?: string;
		/** What another trigger puts on the same button. */
		rest?: Record<string, unknown>;
		trigger?: Snippet<[Record<string, unknown>]>;
	}
	let { menu, at = null, label, rest = {}, trigger }: Props = $props();
	const point = $derived(
		trigger ? undefined : { getBoundingClientRect: () => new DOMRect(at?.x, at?.y, 0, 0) }
	);
	const leave = onEscape(() => menu.onOpenChange(false, 'escape'));
</script>

<!-- `open` is aparté's: bound by two functions, so that it may refuse. -->
<Menu.Root
	bind:open={() => menu.open, (open) => menu.onOpenChange(open, open ? 'trigger' : 'other')}
	onOpenChangeComplete={(open) => {
		if (!open) menu.onClosed();
	}}
>
	{#if trigger}<Menu.Trigger {...rest}>
			{#snippet child({ props })}{@render trigger(props)}{/snippet}
		</Menu.Trigger>{/if}
	<Menu.Content
		align="start"
		class="w-auto min-w-44"
		customAnchor={point}
		{...label ? { 'aria-label': label } : {}}
		onkeydown={leave}
		onCloseAutoFocus={(e) => {
			if (point) e.preventDefault();
		}}
	>
		{#if menu.entries}<Entries entries={menu.entries} act={(id) => menu.onAct(id)} {leave} />
		{:else}<div
				role="status"
				class="flex items-center gap-1.5 px-1.5 py-1 text-sm text-muted-foreground"
			>
				<LoaderCircle aria-hidden="true" class="size-4 animate-spin" />{menu.loadingLabel}
			</div>{/if}
	</Menu.Content>
</Menu.Root>
