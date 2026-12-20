import React from 'react';
import layout from '../new/campaign-setup.module.css';

export function CampaignMetrics({
  metrics,
  className,
  live,
}: {
  metrics: ReadonlyArray<readonly [label: string, value: string | number]>;
  className?: string;
  live?: boolean;
}) {
  return (
    <dl
      className={
        className ? `${layout.delivery} ${className}` : layout.delivery
      }
      aria-live={live ? 'polite' : undefined}
      aria-atomic={live}
    >
      {metrics.map(([label, value]) => (
        <div className={layout.metric} key={label}>
          <dt>{label}</dt>
          <dd className={layout.limit}>
            <strong>{value}</strong>
          </dd>
        </div>
      ))}
    </dl>
  );
}
