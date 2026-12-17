import type { MuzmeshExtension } from './registry';
import { aboutExtension } from './about/extension';
import { reasoningEffortExtension } from './reasoning-effort/extension';

/** Enabled Muzmesh extensions, in nav and settings order. */
export const EXTENSIONS: MuzmeshExtension[] = [
  aboutExtension,
  reasoningEffortExtension,
];
