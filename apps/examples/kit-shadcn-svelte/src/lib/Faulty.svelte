<script lang="ts">
	import type { KitProps } from '@aparte/svelte/kit';

	/** A component that throws: in its template, or in what its click calls. */
	let { when, label, onAct }: KitProps<'button'> & { when: 'mount' | 'update' | 'click' } = $props();
	const said = $derived.by(() => {
		if (when === 'mount' || (when === 'update' && label.endsWith('two'))) throw new Error(`faulty at its ${when}`);
		return label;
	});
	const click = () => {
		if (when === 'click') throw new Error('faulty at a click');
		onAct();
	};
</script>

<button type="button" data-aparte-part="root" onclick={click}>{said}</button>
