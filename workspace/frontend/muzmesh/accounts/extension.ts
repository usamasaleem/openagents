import type { MuzmeshExtension } from '../registry';
import { AccountCard } from './account-card';

export const accountsExtension: MuzmeshExtension = {
  id: 'accounts',
  slots: { 'agent-settings': AccountCard },
};
