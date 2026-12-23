import { readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const ASSET_DIRS = ['cards', 'frames', 'arenas', 'models', 'finishers', 'audio'] as const;

function scanPublicAssets(rootDir: string): Record<(typeof ASSET_DIRS)[number], string[]> {
  const manifest: Record<string, string[]> = {};
  for (const dir of ASSET_DIRS) {
    const fullPath = join(rootDir, 'public', 'assets', dir);
    if (!existsSync(fullPath)) {
      manifest[dir] = [];
      continue;
    }
    manifest[dir] = readdirSync(fullPath).filter((name) => name !== '.gitkeep' && !name.startsWith('.'));
  }
  return manifest as Record<(typeof ASSET_DIRS)[number], string[]>;
}

/**
 * Serves `virtual:asset-manifest` so /src/scene/ checks whether each assetIds file exists
 * on disk before calling TextureLoader or fetch, guaranteeing zero 404 console errors when
 * procedural canvas / Web Audio fallbacks are active during Stage 1 prototyping.
 */
function assetManifestPlugin(): Plugin {
  const virtualId = 'virtual:asset-manifest';
  const resolvedId = '\0' + virtualId;
  let rootDir = process.cwd();

  return {
    name: 'te-ao-maori-asset-manifest',
    configResolved(config) {
      rootDir = resolve(config.root);
    },
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      return null;
    },
    load(id) {
      if (id === resolvedId) {
        const manifest = scanPublicAssets(rootDir);
        return `export const AVAILABLE_ASSETS = ${JSON.stringify(manifest)};`;
      }
      return null;
    },
  };
}

// Configured for Stage 1 Web-first build; ready for Capacitor wrapping.
export default defineConfig({
  plugins: [react(), assetManifestPlugin()],
  base: './',
});
