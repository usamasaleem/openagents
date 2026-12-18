import type { MuzmeshExtension } from '../registry';
import { ArtifactHistory } from './history';

export const artifactsExtension: MuzmeshExtension = { id: 'artifacts', slots: { 'artifact-actions': ArtifactHistory } };
