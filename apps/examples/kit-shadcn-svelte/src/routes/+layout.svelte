<script lang="ts">
	// The chat's own sheet: an app with a kit of its own does not load aparté's look.
	import '@aparte/core/styles.css';
	import './layout.css';
	import './app.css';

	let { children } = $props();
</script>

{@render children()}
