<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';

	let { label, hideLabel, help, error, placeholder, value, multiline, maxLength, disabled, onValue, onEnter, onEscape, onLeave }: KitProps<'field'> = $props();
	const id = $props.id();
	// Holds what is typed, and takes what the chat writes.
	let text = $state('');
	$effect.pre(() => { text = value; });
	const type = (next: string) => { text = next; onValue(next); };
	/** A key nobody listens to goes on: a dialog around the field closes, a form sends. */
	const onkeydown = (e: KeyboardEvent) => {
		const answer = e.isComposing ? null : e.key === 'Enter' ? onEnter : e.key === 'Escape' ? onEscape : null;
		if (!answer) return;
		e.preventDefault();
		if (e.key === 'Escape') e.stopPropagation();
		answer();
	};
	const same = $derived({
		id, disabled, onkeydown, onblur: () => onLeave(), class: 'my-input', 'data-aparte-part': 'input', placeholder: placeholder ?? undefined, maxlength: maxLength ?? undefined,
		'aria-label': hideLabel ? label : undefined, 'aria-invalid': !!error || undefined,
		'aria-describedby': [help && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined
	});
</script>

<div class="my-field">
	{#if !hideLabel}<label for={id}>{label}</label>{/if}
	<!-- ← your Textarea, your Input -->
	{#if multiline}<textarea {...same} bind:value={() => text, type}></textarea>
	{:else}<input {...same} type="text" bind:value={() => text, type} />{/if}
	{#if help}<small id="{id}h">{help}</small>{/if}
	{#if error}<small id="{id}e">{error}</small>{/if}
</div>
