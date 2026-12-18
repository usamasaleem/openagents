'use client';
import { MonitorGrid } from '@/components/monitor/monitor-grid';

/**
 * Step 1 of the Studio Floor plan (muzmesh/STUDIO-FLOOR-PLAN.md): the existing
 * monitor grid as its own page, so it no longer hides behind a workspace
 * setting. Snapshots, computers and trust levels arrive in step 3.
 */
export function FloorView() {
  return <div className="relative h-full min-w-0"><MonitorGrid /></div>;
}
