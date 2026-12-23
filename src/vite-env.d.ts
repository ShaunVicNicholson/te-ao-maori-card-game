/// <reference types="vite/client" />

declare module 'virtual:asset-manifest' {
  export interface AssetManifest {
    cards: string[];
    frames: string[];
    arenas: string[];
    models: string[];
    finishers: string[];
    audio: string[];
  }
  export const AVAILABLE_ASSETS: AssetManifest;
}
