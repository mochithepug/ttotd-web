/** The build's version (vite.config.ts buildVersion): commit, `+` if built with uncommitted changes, build time. */
declare const __BUILD__: string;
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
