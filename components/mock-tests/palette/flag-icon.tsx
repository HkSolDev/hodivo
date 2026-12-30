import React from 'react';

export function FlagIcon({
  filled = true,
  size = 12,
  className,
}: {
  filled?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      fill="none"
    >
      <path
        d="M3 2.5v11M3 3h8.5l-1.75 3L11.5 9H3"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
