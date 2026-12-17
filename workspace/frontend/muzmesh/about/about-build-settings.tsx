'use client';

import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '@/lib/api-base';
import { SettingsCard } from '@/components/settings/settings-card';
import { muzmesh } from '@/muzmesh';

type About = { edition: string; upstream_base: string; build: string | null; extensions: string[] };

export function AboutBuildSettings() {
  const [about, setAbout] = useState<About | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`${getApiBaseUrl()}/v1/muzmesh/about`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body) => { if (active) setAbout(body.data as About); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  const rows: [string, string][] = [
    ['Frontend extensions', muzmesh.extensionIds.join(', ') || 'none'],
    ['Server extensions', about ? about.extensions.join(', ') || 'none' : failed ? 'Server is not a Muzmesh build' : 'Loading'],
    ['Upstream base', about?.upstream_base ?? '-'],
    ['Server build', about?.build ?? '-'],
  ];

  return (
    <SettingsCard title="About this build" description="The Muzmesh edition of OpenAgents running on this server.">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono">{value}</dd>
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}
