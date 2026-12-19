import type { MuzmeshExtension } from '../registry';
import { HandoffStatus, PresenceBeat, ThreadCollab } from './widgets';

export const collabExtension: MuzmeshExtension = {
  id: 'collab',
  slots: { 'thread-header': ThreadCollab, 'handoff-status': HandoffStatus, 'nav-rail-footer': PresenceBeat },
};
