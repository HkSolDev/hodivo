'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  const imgRef = useRef<HTMLImageElement | null>(null);
  const validPath = isJobDepartmentLogoUrl(path) ? path : null;

  useEffect(() => {
    const node = imgRef.current;
    if (validPath && node && node.complete && node.naturalWidth === 0) {
      setFailedPath(validPath);
    }
  }, [validPath]);

  if (!validPath || failedPath === validPath) return null;

  const isExternal = validPath.startsWith('https://');
  return (
    <img
      ref={imgRef}
      className={styles.logo}
      src={validPath}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy={isExternal ? 'no-referrer' : undefined}
      onError={() => setFailedPath(validPath)}
    />
  );
}
