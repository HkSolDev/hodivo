'use client';

import React, { useEffect, useState } from 'react';

// Buttons that jump to parts of one page and show which part is in view.
export function JumpNav({
  sections,
  className,
}: {
  sections: readonly { id: string; label: string }[];
  className: string;
}) {
  const [current, setCurrent] = useState(sections[0]?.id);

  useEffect(() => {
    // The section in view is the last one that has reached the upper third.
    const update = () => {
      const reached = sections.filter(({ id }) => {
        const section = document.getElementById(id);
        return (
          section &&
          section.getBoundingClientRect().top <= window.innerHeight / 3
        );
      });
      setCurrent(reached.at(-1)?.id ?? sections[0]?.id);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [sections]);

  return (
    <nav className={className} aria-label="Jump to section">
      {sections.map(({ id, label }) => (
        <a
          key={id}
          className="control-pill control-pill-tint"
          href={`#${id}`}
          aria-current={current === id ? 'true' : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
