import type { MuzmeshExtension } from './registry';
import { aboutExtension } from './about/extension';

/** Enabled Muzmesh extensions, in nav and settings order. */
export const EXTENSIONS: MuzmeshExtension[] = [
  aboutExtension,
];
