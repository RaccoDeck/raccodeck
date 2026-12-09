import type { Plugin } from 'vite';

export interface FsmPortableBuildOptions { root?: string; }
export interface FsmPortableRuntime { code: string; inputs: string[]; }

export function bundleFsmPortableRuntime(options?: FsmPortableBuildOptions): Promise<FsmPortableRuntime>;
export function createFsmPortablePlugin(options?: FsmPortableBuildOptions): Plugin;
