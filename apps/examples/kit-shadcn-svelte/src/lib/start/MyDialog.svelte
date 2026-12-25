<script lang="ts">
	import { untrack } from 'svelte';
	import { useRoleSlot, type KitProps } from '@aparte/svelte/kit';

	let { open, kind, title, description, closeLabel, size, content, actions, onOpenChange, onAct, onClosed }: KitProps<'dialog'> = $props();
	const id = $props.id();
	const { layer } = useRoleSlot(); // above the page, in the chat's colours: your dialog goes there too
	/** In the layer, open, and gone when `open` says so. */
	const shown = (box: HTMLDialogElement) => {
		layer.append(box);
		box.showModal();
		// A question gives the focus to the answer that changes nothing. Read once: tracked, it would open again with every new answer.
		const safe = untrack(() => actions.find((a) => a.safe));
		if (safe) box.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus();
		return () => {
			box.remove();
			onClosed(); // it has left the page: with an exit animation, say it once that is over
		};
	};
	const onkeydown = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
		e.preventDefault();
		e.stopPropagation(); // or a dialog of your app around the chat closes on the same press
		onOpenChange(false, 'escape');
	};
</script>

{#if open}
	<!-- ← your Dialog -->
	<dialog
		{@attach shown}
		class="my-dialog my-dialog--{size}"
		role={kind === 'alert' ? 'alertdialog' : 'dialog'}
		aria-labelledby={id}
		aria-describedby={description ? `${id}d` : undefined}
		{onkeydown}
	>
		<h2 {id}>{title}</h2>
		{#if description}<p id="{id}d">{description}</p>{/if}
		{@render content?.()}
		{#each actions as a (a.id)}
			<!-- ← your Button -->
			<button class="my-button my-button--{a.emphasis} my-button--{a.tone}" type="button" data-aparte-part={a.id} disabled={a.disabled} onclick={() => onAct(a.id)}>{a.label}</button>
		{/each}
		{#if kind === 'dialog'}<button type="button" data-aparte-part="close" aria-label={closeLabel} onclick={() => onOpenChange(false, 'close')}>×</button>{/if}
	</dialog>
{/if}
