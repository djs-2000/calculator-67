import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function copyPublicExcludingModules(): Plugin {
  return {
    name: 'copy-public-excluding-modules',
    apply: 'build',
    closeBundle() {
      const publicDir = path.resolve(__dirname, 'public');
      const distDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(publicDir)) return;
      fs.mkdirSync(distDir, { recursive: true });
      for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
        if (entry.name === 'modules') continue;
        const srcPath = path.join(publicDir, entry.name);
        const destPath = path.join(distDir, entry.name);
        fs.cpSync(srcPath, destPath, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), copyPublicExcludingModules()],
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  build: {
    copyPublicDir: false,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
