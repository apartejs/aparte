<script lang="ts">
	import { useRoleSlot, type KitProps } from '@aparte/svelte/kit';
	import * as Alert from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import Act from './Act.svelte';
	import Level from './Level.svelte';
	import { onEscape } from './look.js';

	let {
		open,
		kind,
		title,
		description,
		closeLabel,
		size,
		content,
		actions,
		onOpenChange,
		onAct,
		onClosed
	}: KitProps<'dialog'> = $props();
	const width = $derived({ sm: '', md: 'sm:max-w-md', lg: 'sm:max-w-3xl' }[size]);
	const leave = onEscape(() => onOpenChange(false, 'escape'));
	const closed = (now: boolean) => {
		if (!now) onClosed();
	};
	let box = $state<HTMLElement | null>(null);
	/** The focus of a question is on the answer that changes nothing. */
	const first = (e: Event) => {
		const safe = actions.find((a) => a.safe);
		const answer =
			safe && box?.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`);
		if (!answer) return;
		e.preventDefault();
		answer.focus();
	};
	// A press on the veil does not take the focus out of the box.
	const { layer } = useRoleSlot();
	const veil = (e: Event) => {
		if ((e.target as Element).matches('[data-slot$=overlay]')) e.preventDefault();
	};
	$effect(() => {
		layer.addEventListener('mousedown', veil);
		return () => layer.removeEventListener('mousedown', veil);
	});
</script>

{#snippet inner(D: typeof Dialog | typeof Alert)}
	<D.Header>
		<D.Title>{title}</D.Title>{#if description}<D.Description>{description}</D.Description>{/if}
	</D.Header>
	{@render content?.()}
	{#if actions.length}
		<D.Footer>
			{#each actions as { id, label, tone, emphasis, disabled } (id)}
				<Act
					{label}
					{tone}
					{disabled}
					emphasis={kind === 'alert' && emphasis === 'quiet' ? 'soft' : emphasis}
					size="md"
					act={() => onAct(id)}
					data-aparte-part={id}
				/>
			{/each}
		</D.Footer>
	{/if}
{/snippet}

<Level>
	{#if kind === 'alert'}
		<Alert.Root
			bind:open={() => open, (next) => onOpenChange(next, 'other')}
			onOpenChangeComplete={closed}
		>
			<Alert.Content bind:ref={box} class={width} onkeydown={leave} onOpenAutoFocus={first}>
				{@render inner(Alert)}
			</Alert.Content>
		</Alert.Root>
	{:else}
		<Dialog.Root
			bind:open={() => open, (next) => onOpenChange(next, 'other')}
			onOpenChangeComplete={closed}
		>
			<Dialog.Content class={width} showCloseButton={false} onkeydown={leave}>
				{@render inner(Dialog)}
				<Act
					class="absolute end-2 top-2"
					icon="close"
					iconOnly
					label={closeLabel}
					act={() => onOpenChange(false, 'close')}
					data-aparte-part="close"
				/>
			</Dialog.Content>
		</Dialog.Root>
	{/if}
</Level>
