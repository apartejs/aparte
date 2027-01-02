<script lang="ts">
	import type { MenuEntry, MenuItem } from '@aparte/core/kit';
	import * as Menu from '#lib/components/ui/dropdown-menu/index.js';
	import Entries from './Entries.svelte';
	import Glyph from './Glyph.svelte';

	let {
		entries,
		act,
		leave
	}: { entries: readonly MenuEntry[]; act(id: string): void; leave(e: KeyboardEvent): void } =
		$props();
	const same = (i: MenuItem) => ({
		'data-aparte-part': i.id,
		disabled: i.disabled,
		'aria-keyshortcuts': i.keys ?? undefined,
		closeOnSelect: !i.keepOpen,
		onSelect: () => act(i.id)
	});
</script>

{#each entries as e, n ('id' in e ? e.id : n)}
	{#if e.kind === 'separator'}<Menu.Separator />
	{:else if e.kind === 'group'}
		<Menu.Group>
			<Menu.GroupHeading>{e.label}</Menu.GroupHeading><Entries entries={e.entries} {act} {leave} />
		</Menu.Group>
	{:else if e.kind === 'sub'}
		<Menu.Sub>
			<Menu.SubTrigger data-aparte-part={e.id}><Glyph name={e.icon} />{e.label}</Menu.SubTrigger>
			<Menu.SubContent onkeydown={leave}>
				<Entries entries={e.entries} {act} {leave} />
			</Menu.SubContent>
		</Menu.Sub>
	{:else}
		{#snippet face()}
			<Glyph name={e.icon} />
			<span class="flex flex-col">
				<span>{e.label}</span>
				{#if e.description}<span class="text-xs text-muted-foreground">{e.description}</span>{/if}
			</span>
			{#if e.keys}<Menu.Shortcut aria-hidden="true" class="whitespace-nowrap">{e.keys}</Menu.Shortcut>{/if}
		{/snippet}
		{#if e.checked === null}<Menu.Item
				{...same(e)}
				variant={e.tone === 'danger' ? 'destructive' : 'default'}
			>
				{@render face()}
			</Menu.Item>
		{:else}<Menu.CheckboxItem {...same(e)} bind:checked={() => e.checked!, () => {}}>
				{@render face()}
			</Menu.CheckboxItem>{/if}
	{/if}
{/each}
