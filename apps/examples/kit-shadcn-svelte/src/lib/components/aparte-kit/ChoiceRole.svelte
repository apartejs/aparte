<script lang="ts">
	import type { ChoiceOption } from '@aparte/core/kit';
	import type { KitProps } from '@aparte/svelte/kit';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Radio from '#lib/components/ui/radio-group/index.js';
	import Level from './Level.svelte';

	let { label, hideLabel, error, multiple, options, value, disabled, onValue }: KitProps<'choice'> =
		$props();
	const id = $props.id();
	const off = (o: ChoiceOption) => disabled || o.disabled;
	const same = (o: ChoiceOption, n: number) => ({
		id: `${id}${n}`,
		'data-aparte-part': o.value,
		disabled: off(o),
		'aria-keyshortcuts': o.keys ?? undefined,
		'aria-describedby': o.description ? `${id}${n}d` : undefined
	});
	const tick = (one: string, on: boolean) =>
		onValue(on ? [...value, one] : value.filter((v) => v !== one));
</script>

{#snippet lines()}
	{#each options as o, n (o.value)}
		<Field.Field orientation="horizontal" data-disabled={off(o) || undefined}>
			{#if multiple}<Checkbox
					{...same(o, n)}
					bind:checked={() => value.includes(o.value), (on) => tick(o.value, on)}
				/>
			{:else}<Radio.Item {...same(o, n)} value={o.value} />{/if}
			<Field.Content>
				<!-- The label is the whole line, from the control to the end: a press on any of it answers. -->
				<Field.Label for="{id}{n}" class="-ms-2 w-auto flex-col items-start gap-0.5 ps-2">
					<span>
						{o.label}{#if o.badge}{' '}
							<span class="rounded-full border px-1.5 text-xs font-normal">{o.badge}</span>{/if}
					</span>
					<!-- It describes the control, and is not in its name. -->
					{#if o.description}<Field.Description id="{id}{n}d" aria-hidden="true"
							>{o.description}</Field.Description
						>{/if}
				</Field.Label>
			</Field.Content>
			{#if o.keys}<kbd aria-hidden="true" class="text-xs text-muted-foreground">{o.keys}</kbd>{/if}
		</Field.Field>
	{/each}
{/snippet}

<Level>
	<Field.Set aria-describedby={error ? `${id}e` : undefined}>
		<Field.Legend {id} variant="label" class={hideLabel ? 'sr-only' : undefined}>
			{label}
		</Field.Legend>
		{#if multiple}<Field.Group data-slot="checkbox-group">{@render lines()}</Field.Group>
		{:else}<Radio.Root
				aria-labelledby={id}
				aria-invalid={!!error || undefined}
				bind:value={() => value[0] ?? '', (next) => onValue([next])}
			>
				{@render lines()}
			</Radio.Root>{/if}
		{#if error}<Field.Error id="{id}e">{error}</Field.Error>{/if}
	</Field.Set>
</Level>
