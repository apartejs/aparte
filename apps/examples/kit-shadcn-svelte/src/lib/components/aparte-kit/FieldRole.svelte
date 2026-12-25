<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';

	let {
		label,
		hideLabel,
		help,
		error,
		placeholder,
		value,
		multiline,
		maxLength,
		disabled,
		onValue,
		onEnter,
		onEscape,
		onLeave
	}: KitProps<'field'> = $props();
	const id = $props.id();
	// The text on the screen is this component's: aparté says nothing while a word is being composed.
	let text = $state('');
	$effect.pre(() => {
		text = value;
	});
	const typed = (next: unknown) => {
		text = String(next);
		onValue(text);
	};
	/** A key nobody listens to goes on: a dialog around the field closes, a form sends. */
	const onkeydown = (e: KeyboardEvent) => {
		const answer = e.isComposing
			? null
			: e.key === 'Enter'
				? onEnter
				: e.key === 'Escape'
					? onEscape
					: null;
		if (!answer) return;
		e.preventDefault();
		if (e.key === 'Escape') e.stopPropagation();
		answer();
	};
	const same = $derived({
		id,
		disabled,
		onkeydown,
		onblur: () => onLeave(),
		'data-aparte-part': 'input',
		placeholder: placeholder ?? undefined,
		maxlength: maxLength ?? undefined,
		'aria-invalid': !!error || undefined,
		'aria-label': hideLabel ? label : undefined,
		'aria-describedby': [help && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined
	});
</script>

<Field.Field data-invalid={!!error || undefined} data-disabled={disabled || undefined}>
	{#if !hideLabel}<Field.Label for={id}>{label}</Field.Label>{/if}
	{#if multiline}<Textarea {...same} bind:value={() => text, typed} />
	{:else}<Input {...same} type="text" bind:value={() => text, typed} />{/if}
	{#if help}<Field.Description id="{id}h">{help}</Field.Description>{/if}
	{#if error}<Field.Error id="{id}e">{error}</Field.Error>{/if}
</Field.Field>
