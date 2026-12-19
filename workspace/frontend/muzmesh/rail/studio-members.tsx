'use client';
import { SidebarMembers } from '@/components/layout/sidebar-members';
import { useTeamRoster } from '@/hooks/use-team-roster';

/** People, only once someone besides the bots is on the team (no "Members (0/0)"). */
export function StudioMembers({ showLabels }: { showLabels: boolean }) {
  const team = useTeamRoster();
  return team.length > 0 ? <SidebarMembers showLabels={showLabels} /> : null;
}
