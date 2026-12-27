import Link from 'next/link';

export default function RoleNotFound() {
  return (
    <div className="corp-page corp-role-page">
      <div className="corp-card corp-empty">
        <h1>This role path was not found</h1>
        <p className="corp-muted">
          It may have moved, or the address is wrong.
        </p>
        <Link
          href="/corporate/prepare"
          className="corp-button corp-button-quiet"
        >
          All roles
        </Link>
      </div>
    </div>
  );
}
