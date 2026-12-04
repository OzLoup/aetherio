import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // TV boxes keep old WebViews (Chrome 101 on BlueStacks, often older on
    // TVs): Tailwind 4 writes `@media (width >= 40rem)`, unknown before
    // Chrome 104, so every sm:/lg: style was dropped and TVs got the phone
    // layout. Lowered to min-width (and other newer CSS) for them.
    cssTarget: ['chrome87', 'safari14', 'firefox90'],
    rolldownOptions: {
      output: {
        // Libraries in their own files: they rarely change, so after a
        // deploy browsers keep them cached and only fetch the app code.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\/]/, priority: 30 },
            { name: 'ui', test: /node_modules[\/](@radix-ui|@floating-ui|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden|get-nonce|tailwind-merge|clsx|class-variance-authority)[\/]/, priority: 20 },
            { name: 'motion', test: /node_modules[\/](motion|framer-motion|motion-dom|motion-utils)[\/]/, priority: 20 },
          ],
        },
      },
    },
  },
})