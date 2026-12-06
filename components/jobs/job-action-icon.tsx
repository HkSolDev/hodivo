import React from 'react';

const paths = {
  external: 'M13 5h6v6m0-6-8 8m6 0v6H5V7h6',
  document: 'M7 3h7l4 4v14H7zM14 3v5h4M10 12h5m-5 4h5',
  share:
    'M8.6 10.6l6.8-3.8m-6.8 6.6 6.8 3.8M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  calendar: 'M4 6h16v14H4zM8 3v6m8-6v6M4 10h16',
  fee: 'M4 6h16v12H4zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM7 12h.01M17 12h.01',
  vacancies:
    'M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm6 10v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M16 4.2a3 3 0 0 1 0 5.6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10h.01',
  checklist: 'm3 6 2 2 4-4m-6 11 2 2 4-4M12 6h9m-9 9h9',
  shield: 'M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6zM9 12l2 2 4-4',
  book: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14',
  video: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  briefcase: 'M3 8h18v12H3zM8 8V4h8v4M3 13h18',
  save: 'M6 4h12v16l-6-4-6 4z',
};

export function JobActionIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      data-action-icon={name}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
