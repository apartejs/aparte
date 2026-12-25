<script lang="ts">
	// The button of every role: your Button. An icon alone says its name in a `title`, or in your Tooltip with `tip`.
	import { mergeProps } from 'bits-ui';
	import type { Emphasis, IconName, Size, Tone } from '@aparte/core/kit';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { cn } from '#lib/utils.js';
	import Glyph from './Glyph.svelte';
	import { look, reddened, sized } from './look.js';

	interface Props {
		label: string;
		icon?: IconName | null;
		iconOnly?: boolean;
		tone?: Tone;
		emphasis?: Emphasis;
		size?: Size;
		shape?: 'auto' | 'round' | 'block';
		disabled?: boolean;
		pressed?: boolean | null;
		expanded?: boolean | null;
		description?: string | null;
		badge?: string | null;
		keys?: string | null;
		act?: () => void;
		/** For a row of buttons. On what opens a menu, the tooltip would come back with the focus, over the menu's own key. */
		tip?: boolean;
		class?: string;
		/** What a trigger of Bits puts on its button. */
		[attribute: string]: unknown;
	}
	let {
		label,
		icon = null,
		iconOnly = false,
		tone = 'neutral',
		emphasis = 'quiet',
		size = 'sm',
		shape = 'auto',
		disabled = false,
		pressed = null,
		expanded = null,
		description = null,
		badge = null,
		keys = null,
		act,
		tip = false,
		class: more = '',
		...rest
	}: Props = $props();
	const id = $props.id();
	const bare = $derived(iconOnly && !!icon);
	// Only what there is to say: an `undefined` would hide what Bits says on the same button.
	const said = $derived({
		...(bare
			? { 'aria-label': label }
			: description
				? { 'aria-label': [label, badge].filter(Boolean).join(' '), 'aria-describedby': id }
				: {}),
		...(pressed !== null && { 'aria-pressed': pressed }),
		...(expanded !== null && { 'aria-expanded': expanded }),
		...(keys && { 'aria-keyshortcuts': keys }),
		...(bare && !tip && { title: label })
	});
	const wears = $derived(
		cn(
			'aria-pressed:bg-muted',
			shape === 'round' && 'rounded-full',
			shape === 'block' && 'w-full justify-start',
			(description || shape === 'block') && 'h-auto py-1.5 text-start whitespace-normal',
			reddened(tone, emphasis),
			more
		)
	);
</script>

{#snippet face(props: Record<string, unknown>)}
	<Button
		type="button"
		{...mergeProps(props, { onclick: () => act?.() })}
		{...said}
		{disabled}
		variant={look(tone, emphasis)}
		size={sized(size, bare)}
		class={wears}
	>
		<Glyph name={icon} />
		{#if !bare}
			<span class={description ? 'flex flex-col' : undefined}>
				<span>
					{label}{#if badge}{' '}
						<span class="rounded-full border px-1.5 text-xs font-normal">{badge}</span>{/if}
				</span>
				{#if description}<span {id} class="font-normal text-muted-foreground">
						{description}
					</span>{/if}
			</span>
			{#if keys}<kbd aria-hidden="true" class="ms-auto text-xs text-muted-foreground">
					{keys}
				</kbd>{/if}
		{/if}
	</Button>
{/snippet}

{#if bare && tip}
	<Tooltip.Root>
		<Tooltip.Trigger {...rest}>
			{#snippet child({ props })}{@render face(props)}{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content>{label}</Tooltip.Content>
	</Tooltip.Root>
{:else}{@render face(rest)}{/if}
