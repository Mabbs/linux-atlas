import { defineConfig } from 'vite';

// Relative base keeps asset URLs working both at the domain root and under the
// GitHub Pages project path (/linux-atlas/). The app uses hash routes, so no
// server-side SPA rewrites are required in production.
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  // Explicit dependency list keeps startup deterministic (the automatic
  // crawler can stall on large three.js example graphs in some environments).
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'three',
      'three/examples/jsm/geometries/RoundedBoxGeometry.js',
      'three/examples/jsm/controls/OrbitControls.js',
      'three/examples/jsm/postprocessing/EffectComposer.js',
      'three/examples/jsm/postprocessing/RenderPass.js',
      'three/examples/jsm/postprocessing/UnrealBloomPass.js',
      'three/examples/jsm/postprocessing/OutputPass.js',
    ],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2800 },
});
