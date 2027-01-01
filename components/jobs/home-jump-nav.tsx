'use client';

import React, { useEffect, useState } from 'react';
import styles from './home-overview.module.css';

const SECTIONS = [
  { id: 'jobs', label: 'Jobs' },
  { id: 'results', label: 'Results' },
  { id: 'admit-cards', label: 'Admit Cards' },
] as const;

export function HomeJumpNav() {
  const [current, setCurrent] = useState<string>(SECTIONS[0].id);

  useEffect(() => {
    // The section in view is the last one that has reached the upper third.
    const update = () => {
      const reached = SECTIONS.filter(({ id }) => {
        const section = document.getElementById(id);
        return (
          section &&
          section.getBoundingClientRect().top <= window.innerHeight / 3
        );
      });
      setCurrent(reached.at(-1)?.id ?? SECTIONS[0].id);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return (
    <nav className={styles.jumpNav} aria-label="Jump to section">
      {SECTIONS.map(({ id, label }) => (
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
