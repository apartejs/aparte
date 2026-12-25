<script lang="ts">
	/**
	 * An app with a chat drawn by its own shadcn-svelte components. `?dialog` puts the chat in a `Dialog`
	 * of the app, `?kit=native|aparte` takes the kit away or puts aparté's own, `?dark` is the dark theme.
	 */
	import { flushSync, setContext } from 'svelte';
	import { aparteGlobalConfig, mountButton } from '@aparte/core';
	import { setupAparteKit } from '@aparte/kit';
	import { defineKit } from '@aparte/svelte/kit';
	import { aparteKit } from '#lib/components/aparte-kit/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import Chat from '#lib/Chat.svelte';
	import Heavy from '#lib/Heavy.svelte';
	import WorkspaceButton from '#lib/WorkspaceButton.svelte';
	import type { RealChat } from '../../../../../e2e/kit/realchat';

	const query = new URLSearchParams(location.search);
	document.documentElement.classList.toggle('dark', query.has('dark'));
	setContext('workspace', 'acme');
	if (query.get('kit') === 'aparte') setupAparteKit();
	const own = aparteGlobalConfig.getKit() ?? null;
	const mine = defineKit({ contract: 1, name: aparteKit.name, roles: { button: WorkspaceButton } });
	const kit = query.has('kit') ? (query.get('kit') === 'aparte' ? own : null) : { ...aparteKit, roles: { ...aparteKit.roles, ...mine.roles } };
	const look = query.get('kit') === 'aparte' ? import('@aparte/kit/styles.css') : null;

	let page = $state(0);
	let open = $state(true);
	$effect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open) : 'none'; });

	function onready(real: RealChat) {
		real.navigate = async (every) => {
			const box = real.chat.appendChild(document.createElement('div'));
			let n = 0;
			const ask = () => ({ label: `Count ${n}`, onAct() {} });
			const handle = mountButton(box, ask(), { owner: box });
			await new Promise((done) => setTimeout(done, 100));
			const start = performance.now();
			const timer = every ? setInterval(() => { n++; handle.update(ask()); }, every) : 0;
			flushSync(() => { page++; });
			clearInterval(timer);
			const took = performance.now() - start;
			handle.destroy();
			box.remove();
			return took;
		};
	}
</script>

<div id="page" data-page={page}>{#if page}{#key page}{#each { length: 100 }}<Heavy />{/each}{/key}{/if}</div>
{#await look then}
	{#if query.has('dialog')}
		<Dialog.Root bind:open>
			<Dialog.Content class="sm:max-w-3xl" style="height: 620px; overflow: hidden">
				<Dialog.Title>The app's window</Dialog.Title>
				<Chat {kit} height="540px" {onready} />
			</Dialog.Content>
		</Dialog.Root>
	{:else}<Chat {kit} height="100dvh" {onready} />{/if}
{/await}
