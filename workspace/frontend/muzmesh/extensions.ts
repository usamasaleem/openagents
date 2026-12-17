import { developmentExtension } from "./development/extension";
import { teamExtension } from './team/extension';
import type { MuzmeshExtension } from './registry';
import { aboutExtension } from './about/extension';
import { reasoningEffortExtension } from './reasoning-effort/extension';
import { usageExtension } from './usage/extension';
import { executionExtension } from './execution/extension';

/** Enabled Muzmesh extensions, in nav and settings order. */
export const EXTENSIONS: MuzmeshExtension[] = [
  aboutExtension,
  reasoningEffortExtension,
  usageExtension,
  teamExtension,
  developmentExtension,
  executionExtension,
];
