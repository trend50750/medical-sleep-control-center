import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

export default defineConfig({
  plugins:[react()],
  base:'./',
  define:{__MSCC_ADMIN_BUILD__:'true'},
  resolve:{alias:[{find:'./session-navigation',replacement:fileURLToPath(new URL('./src/live/production-navigation.ts',import.meta.url))}]},
  build:{assetsInlineLimit:0,outDir:'dist-production',rollupOptions:{input:'app.html'}},
});
