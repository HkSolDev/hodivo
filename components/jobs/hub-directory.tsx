import Link from 'next/link';
import { hubPath, type JobHubGroup } from './job-hubs';
import { getJobsBackendUrl } from './jobs-server-cache';
import { populatedHubs } from './populated-hubs';
import styles from './hub-directory.module.css';

const GROUPS: [JobHubGroup, string][] = [
  ['urgency', 'By date'],
  ['education', 'By qualification'],
  ['sector', 'By field'],
  ['state', 'By state'],
];

export async function HubDirectory() {
  const populated = await populatedHubs(getJobsBackendUrl(), {
    keepFailed: true,
  });

  return (
    // Closed so keyboard users pass it in one stop; the links stay in the HTML.
    <details className={styles.directory}>
      <summary>Browse all job categories</summary>
      {GROUPS.map(([group, title]) => {
        const hubs = populated.filter((hub) => hub.group === group);
        if (!hubs.length) return null;
        return (
          <nav key={group} aria-label={title}>
            <h2>{title}</h2>
            <ul>
              {hubs.map((hub) => (
                <li key={hub.slug}>
                  <Link href={hubPath(hub.slug)} prefetch={false}>
                    {hub.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        );
      })}
    </details>
  );
}
