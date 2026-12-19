import { EXTENSIONS } from './extensions';
import { createRegistry } from './registry';

export * from './registry';

/** The live registry built from `extensions.ts`. */
export const muzmesh = createRegistry(EXTENSIONS);
