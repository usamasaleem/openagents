import type { MuzmeshExtension } from '../registry';
import { DutyCard } from './duty-card';
import { RoutinePanel } from './routine-panel';
import { StopSwitch } from './stop-switch';

export const employeesExtension: MuzmeshExtension = {
  id: 'employees',
  slots: { 'agent-settings': DutyCard, 'routine-details': RoutinePanel, 'routines-header': StopSwitch },
};
