<script lang="ts">
	/** The page the conformance suite drives. No wrapper is around: the kit draws in a tree of its own. */
	import { onMount } from 'svelte';
	import '@aparte/core';
	import { defineKit } from '@aparte/svelte/kit';
	import { aparteKit, chatRoles } from '#lib/components/aparte-kit/index.js';
	import FaultyClick from '#lib/FaultyClick.svelte';
	import FaultyMount from '#lib/FaultyMount.svelte';
	import FaultyUpdate from '#lib/FaultyUpdate.svelte';
	import { myKit } from '#lib/start/my-kit.js';
	import { startConformance } from '../../../../../../e2e/kit/harness';

	/** A component that throws is a real one of Svelte. */
	const FAULTY = { mount: FaultyMount, update: FaultyUpdate, click: FaultyClick };
	const faulty = (when: keyof typeof FAULTY) => defineKit({ contract: 1, name: `faulty at its ${when}`, roles: { ...chatRoles, button: FAULTY[when] } });
	onMount(() => { 
		// `?start`: the kit a reader starts theirs from, instead of this app's.
		startConformance(location.search.includes('start') ? myKit : aparteKit, { faulty });
	 });
</script>
