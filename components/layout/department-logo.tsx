'use client';

import React, { useState } from 'react';
import { isJobDepartmentLogoUrl } from '../../frontend/job-department-logo';
import styles from './department-logo.module.css';

export function DepartmentLogo({
  path,
  size = 26,
}: {
  path?: string | null;
  size?: number;
}) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  if (!isJobDepartmentLogoUrl(path) || failedPath === path) return null;

  const isExternal = path.startsWith('https://');
  return (
    <img
      ref={(node) => {
        if (node && node.complete && node.naturalWidth === 0) {
          setFailedPath(path);
        }
      }}
      className={styles.logo}
      src={path}
      alt=""
      width={size}
      height={size}
      referrerPolicy={isExternal ? 'no-referrer' : undefined}
      onError={() => setFailedPath(path)}
    />
  );
}
