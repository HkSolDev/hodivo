import Link from 'next/link';
import styles from '../../app/advertise/advertise.module.css';

export function OperatorAccessRequired() {
  return (
    <div className={`container ${styles.page} ${styles.accessGate}`}>
      <h1>Operator access required</h1>
      <p className={styles.subtitle}>
        This page is restricted to authorized operators with a verified email
        matching the deployment allowlist.
      </p>
      <Link href="/sign-in" className="button button-secondary">
        Sign in
      </Link>
    </div>
  );
}
