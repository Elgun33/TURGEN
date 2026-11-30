import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Derleme çıktısı tek bir HTML dosyasıdır: dist/index.html çift tıklanarak
// sunucu olmadan açılabilir.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  base: './',
  // Tauri (masaüstü) geliştirme sunucusu: sabit port, Rust klasörü izlenmez
  clearScreen: false,
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
