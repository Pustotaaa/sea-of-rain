import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    rollupOptions: { output: { manualChunks(id) {
      if (id.includes('/@dimforge/rapier3d-compat/')) return 'physics';
      if (id.includes('/node_modules/three/')) return 'three';
      if (id.includes('/node_modules/howler/')) return 'audio';
    } } },
  },
});
