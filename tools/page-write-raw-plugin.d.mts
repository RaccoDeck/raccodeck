import type { Plugin } from 'vite';
export interface PageWriteRawBuildOptions { root?: string; }
export function compactPageWriteReceiver(source: string): Promise<string>;
export function compactPageReadReceiver(source: string): Promise<string>;
export function compactCanonicalReceiver(source: string): Promise<string>;
export function createPageWriteRawPlugin(options?: PageWriteRawBuildOptions): Plugin;
export function createPageReadRawPlugin(options?: PageWriteRawBuildOptions): Plugin;
export function createPageReaderFunctionRawPlugins(options?: PageWriteRawBuildOptions): Plugin[];
