<script lang="ts">
	import { useRoleSlot, type KitProps } from '@aparte/svelte/kit';

	let { label, description, badge, icon, iconOnly, tone, emphasis, size, disabled, pressed, expanded, keys, onAct }: KitProps<'button'> = $props();
	const slot = useRoleSlot(); // `icon(name)` is the chat's own icon; yours: a table from the name to your component
	const id = $props.id();
	const alone = $derived(iconOnly && !!icon);
</script>

<!-- ← your Button -->
<button
	class="my-button my-button--{emphasis} my-button--{size} my-button--{tone}"
	type="button"
	data-aparte-part="root"
	{disabled}
	title={alone ? label : undefined}
	aria-label={alone ? label : description ? [label, badge].filter(Boolean).join(' ') : undefined}
	aria-describedby={description && !alone ? id : undefined}
	aria-pressed={pressed ?? undefined}
	aria-expanded={expanded ?? undefined}
	aria-keyshortcuts={keys ?? undefined}
	onclick={() => onAct()}
>
	{#if icon}<span aria-hidden="true">{@html slot.icon(icon)}</span>{/if}
	{#if !alone}
		{label}
		{#if badge}<small>{badge}</small>{/if}
		{#if keys}<kbd aria-hidden="true">{keys}</kbd>{/if}
		{#if description}<small {id}>{description}</small>{/if}
	{/if}
</button>
