<script setup lang="ts">
import { ref } from "vue";

const count = ref(0);
</script>

<template>
  <section class="card">
    <h2>Vue Counter</h2>
    <p>Current value: {{ count }}</p>
    <button type="button" @click="count += 1">Increment</button>
  </section>
</template>

<style scoped>
.card {
  padding: 16px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  max-width: 360px;
}
</style>
