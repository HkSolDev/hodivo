import React from 'react';
import { isJobDepartmentLogoPath } from '../../frontend/job-department-logo';
import styles from './department-logo.module.css';

export function DepartmentLogo({
  path,
  size = 26,
}: {
  path?: string | null;
  size?: number;
}) {
  if (!isJobDepartmentLogoPath(path)) return null;

  return (
    <img className={styles.logo} src={path} alt="" width={size} height={size} />
  );
}
