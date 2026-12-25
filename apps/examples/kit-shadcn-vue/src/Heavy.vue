<script setup lang="ts">
// Four milliseconds of rendering, one of a hundred: a page of the app that is slow to come.
const until = performance.now() + 4
while (performance.now() < until) { /* a page */ }
</script>

<template><i hidden /></template>
