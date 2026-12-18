import { developmentExtension } from './development/meta';
import { teamExtension } from './team/meta';
import { businessExtension } from './business/meta';
import { homeExtension } from './home/meta';
import { floorExtension } from './floor/meta';
import { botsExtension } from './bots/meta';
import type { MuzmeshExtension } from './registry';
import { aboutExtension } from './about/extension';
import { reasoningEffortExtension } from './reasoning-effort/extension';
import { usageExtension } from './usage/extension';
import { executionExtension } from './execution/extension';
import { collabExtension } from './collab/extension';

/** Enabled Muzmesh extensions, in nav and settings order. */
export const EXTENSIONS: MuzmeshExtension[] = [
  homeExtension,
  botsExtension,
  floorExtension,
  aboutExtension,
  reasoningEffortExtension,
  usageExtension,
  teamExtension,
  businessExtension,
  developmentExtension,
  executionExtension,
  collabExtension,
];
