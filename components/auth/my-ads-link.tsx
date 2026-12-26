'use client';

import Link from 'next/link';
import { useWorkspace } from '@/components/providers/workspace-provider';

export function MyAdsLink({
  className,
  onClick,
}: {
  className?: string;
  onClick?: () => void;
}) {
  const { isAdvertiser } = useWorkspace();
  if (!isAdvertiser) return null;

  return (
    <Link href="/advertise/my-ads" className={className} onClick={onClick}>
      My ads
    </Link>
  );
}
