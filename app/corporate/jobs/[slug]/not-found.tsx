import Link from 'next/link';

export default function JobNotListed() {
  return (
    <div className="corp-page">
      <h1>This job is not listed</h1>
      <p>It may have closed, or the address is wrong.</p>
      <Link href="/corporate/jobs">See open jobs</Link>
    </div>
  );
}
