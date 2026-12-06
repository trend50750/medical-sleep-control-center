import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],base:'./',define:{__MSCC_ADMIN_BUILD__:'false'},build:{outDir:'dist'}});
