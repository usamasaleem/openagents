import { createElement } from 'react';
import type { MuzmeshExtension, SlotProps } from '../registry';
import { ArtifactComments } from './comments';
import { ArtifactHistory } from './history';

function ArtifactTools(props: SlotProps['artifact-actions']) {
  return [createElement(ArtifactComments, { key: 'c', fileId: props.fileId }), createElement(ArtifactHistory, { key: 'h', ...props })];
}

export const artifactsExtension: MuzmeshExtension = { id: 'artifacts', slots: { 'artifact-actions': ArtifactTools } };
