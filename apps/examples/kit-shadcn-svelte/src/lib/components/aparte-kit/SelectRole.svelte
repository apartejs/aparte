<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Command as Bits } from 'bits-ui';
	import { filterGroups, type SelectGroup, type SelectOption } from '@aparte/core/kit';
	import type { KitProps } from '@aparte/svelte/kit';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import Level from './Level.svelte';
	import { onEscape, sized } from './look.js';

	let {
		label,
		hideLabel,
		placeholder,
		loadingLabel,
		value,
		groups,
		search,
		emphasis,
		size,
		disabled,
		onValue,
		onOpenChange,
		onGroupOpen
	}: KitProps<'select'> = $props();
	let open = $state(false);
	let query = $state('');
	const current = $derived(groups.flatMap((g) => g.options).find((o) => o.value === value)?.label);
	const show = (now: boolean) => {
		if (now) for (const g of groups) if (!g.open) onGroupOpen(g.id); // the list does not fold
		query = '';
		open = now;
		onOpenChange(now);
	};
	const leave = onEscape(() => show(false));
</script>

{#snippet line(o: SelectOption)}
	<span class="flex flex-col items-start">
		<span>{o.label}</span>
		{#if o.description}<span class="text-xs text-muted-foreground">{o.description}</span>{/if}
	</span>
{/snippet}
{#snippet busy(g: SelectGroup)}
	{#if g.loading}<div class="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground">
			<LoaderCircle aria-hidden="true" class="size-4 animate-spin" />{loadingLabel}
		</div>{/if}
{/snippet}

<Level>
	<div class="flex w-fit flex-col gap-1.5">
		{#if !hideLabel}<span aria-hidden="true" class="text-sm font-medium">{label}</span>{/if}
		{#if search}
			<Popover.Root bind:open={() => open, show}>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							type="button"
							variant={emphasis === 'quiet' ? 'ghost' : 'outline'}
							size={sized(size, false)}
							role="combobox"
							aria-expanded={open}
							aria-label={label}
							{disabled}
							data-aparte-part="trigger"
						>
							{current ?? placeholder}<ChevronDown
								aria-hidden="true"
								class="text-muted-foreground"
							/>
						</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content
					align="start"
					class="w-auto min-w-56 p-0"
					aria-label={label}
					onkeydown={leave}
				>
					<!-- Bits sorts by moving its nodes, and keeps old options when the list changes: aparté's own filter does it. -->
					<Command.Root shouldFilter={false}>
						<Command.Input
							bind:value={query}
							placeholder={search.placeholder}
							aria-label={search.placeholder}
						/>
						<Command.List aria-label={label}>
							<!-- Without it, Bits does not tie the field to the list. -->
							<Bits.Viewport>
								<Command.Empty>{search.empty}</Command.Empty>
								{#each filterGroups(groups, query) as g (g.id)}
									<Command.Group value={g.id} heading={g.label ?? undefined}>
										{#each g.options as o (o.value)}
											<Command.Item
												value={o.value}
												data-checked={o.value === value}
												disabled={o.disabled}
												onSelect={() => {
													onValue(o.value);
													show(false);
												}}
											>
												{@render line(o)}
											</Command.Item>
										{/each}
										{@render busy(g)}
									</Command.Group>
								{/each}
							</Bits.Viewport>
						</Command.List>
					</Command.Root>
				</Popover.Content>
			</Popover.Root>
		{:else}
			<Select.Root
				type="single"
				bind:open={() => open, show}
				bind:value={
					() => value ?? '',
					(next) => {
						if (next) onValue(next);
					}
				}
				{disabled}
			>
				<!-- The focus stays on the trigger while the list is open: Escape is heard there. -->
				<Select.Trigger
					size={size === 'sm' ? 'sm' : 'default'}
					class={emphasis === 'quiet'
						? 'border-transparent bg-transparent shadow-none dark:bg-transparent'
						: undefined}
					aria-label={label}
					data-aparte-part="trigger"
					onkeydown={(e) => {
						if (open) leave(e);
					}}
				>
					{current ?? placeholder}
				</Select.Trigger>
				<Select.Content aria-label={label}>
					{#each groups as g (g.id)}
						<Select.Group>
							{#if g.label}<Select.Label>{g.label}</Select.Label>{/if}
							{#each g.options as o (o.value)}<Select.Item
									value={o.value}
									label={o.label}
									disabled={o.disabled}
								>
									{@render line(o)}
								</Select.Item>{/each}
							{@render busy(g)}
						</Select.Group>
					{/each}
				</Select.Content>
			</Select.Root>
		{/if}
	</div>
</Level>
