<script lang="ts">
	// The chat and its list, written with the wrapper's components: what an app writes.
	import { onMount } from 'svelte';
	import type { AparteConversationList, AparteMessage } from '@aparte/core';
	import type { AparteKit } from '@aparte/core/kit';
	import { AparteChat, AparteUi } from '@aparte/svelte';
	import { startRealChat, type RealChat } from '../../../../../e2e/kit/realchat';

	/** `onready` gets what the measures and the gesture tests drive (`window.realchat`). */
	let { kit, height, onready }: { kit: AparteKit | null; height: string; onready?(chat: RealChat): void } = $props();
	let messages = $state.raw<AparteMessage[]>([]);
	let list = $state<{ getElement(): HTMLElement | null }>();
	let chat = $state<{ getElement(): HTMLElement | null }>();
	const picker = { 'auto-select': true, searchable: true };
	onMount(() => {
		onready?.(startRealChat(kit, {
			drawn: {
				list: list!.getElement() as AparteConversationList,
				chat: chat!.getElement()!,
				setMessages: (next) => { messages = next; }
			}
		}));
	});
</script>

<div class="chat-page" style="display: grid; height: {height}">
	<div class="chat-side" style="overflow: auto; padding: 8px"><AparteUi bind:this={list} name="aparte-conversation-list" /></div>
	<AparteChat bind:this={chat} bind:messages style="min-width: 0; height: 100%">
		{#snippet toolbar()}<AparteUi name="aparte-model-selector" props={picker} />{/snippet}
	</AparteChat>
</div>
