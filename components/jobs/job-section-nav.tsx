'use client';

import React, { useEffect, useState } from 'react';
import { JobActionIcon } from './job-action-icon';
import styles from './job-section-nav.module.css';

export type JobNavSection = {
  id: string;
  label: string;
  optional?: boolean;
};

const sectionIcons: Record<
  string,
  React.ComponentProps<typeof JobActionIcon>['name']
> = {
  qualification: 'document',
  'dates-fees': 'calendar',
  eligibility: 'shield',
  links: 'external',
  'exam-updates': 'calendar',
  'exam-prep': 'book',
  videos: 'video',
  'similar-jobs': 'briefcase',
  'prepare-tools': 'document',
};

function showSections(container: HTMLElement, target: HTMLElement) {
  const previous = document.getElementById(
    container.dataset.activeSection ?? '',
  );
  if (previous instanceof HTMLDetailsElement && previous !== target) {
    previous.open = false;
  }
  container.dataset.activeSection = target.id;
  for (const section of Array.from(container.children)) {
    section.toggleAttribute(
      'hidden',
      target !== container && !section.contains(target),
    );
  }
}

export function JobSectionNav({
  sections,
  contentId,
}: {
  sections: readonly JobNavSection[];
  contentId: string;
}) {
  const [activeId, setActiveId] = useState(contentId);
  const [presentOptionalIds, setPresentOptionalIds] = useState<string[]>([]);

  useEffect(() => {
    const optionalSections = sections.filter((section) => section.optional);
    if (!optionalSections.length) return;
    const container = document.getElementById(contentId);
    if (!container) return;

    const syncPresent = () => {
      const next = optionalSections
        .filter((section) => {
          const el = document.getElementById(section.id);
          return Boolean(el && container.contains(el));
        })
        .map((section) => section.id);
      setPresentOptionalIds((prev) =>
        prev.length === next.length && prev.every((id, i) => id === next[i])
          ? prev
          : next,
      );
    };

    syncPresent();
    const observer = new MutationObserver(syncPresent);
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [contentId, sections]);

  useEffect(() => {
    function revealTargetById(id: string) {
      const container = document.getElementById(contentId);
      const target = document.getElementById(id);
      if (!container || !target || !container.contains(target)) return;

      if (
        target instanceof HTMLDetailsElement &&
        sections.some((section) => section.id === target.id)
      ) {
        showSections(container, target);
        target.open = true;
        setActiveId(target.id);
        target.scrollIntoView({ block: 'start' });
        return;
      }

      const wasHidden = Boolean(target.closest('[hidden]'));
      if (wasHidden) {
        showSections(container, container);
        setActiveId(contentId);
      }
      if (target instanceof HTMLDetailsElement && !target.open) {
        target.open = true;
        target.scrollIntoView({ block: 'start' });
      } else if (wasHidden) {
        target.scrollIntoView({ block: 'start' });
      }
    }

    function revealLinkedSection() {
      const id = window.location.hash.slice(1);
      if (id) revealTargetById(id);
    }

    function onDocumentClick(event: MouseEvent) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const anchor = (event.target as Element | null)?.closest('a[href^="#"]');
      const href = anchor?.getAttribute('href');
      if (!href || href.length < 2) return;
      if (window.location.hash === href) {
        revealTargetById(href.slice(1));
      }
    }

    revealLinkedSection();
    window.addEventListener('hashchange', revealLinkedSection);
    document.addEventListener('click', onDocumentClick);
    return () => {
      window.removeEventListener('hashchange', revealLinkedSection);
      document.removeEventListener('click', onDocumentClick);
    };
  }, [contentId, sections]);

  function selectSection(
    event: React.MouseEvent<HTMLAnchorElement>,
    id: string,
  ) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const container = document.getElementById(contentId);
    const target = document.getElementById(id);
    if (!container || !target || !container.contains(target)) return;

    event.preventDefault();
    if (
      window.location.hash === `#${container.dataset.activeSection}` &&
      target.id !== container.dataset.activeSection
    ) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
    }
    showSections(container, target);
    if (target instanceof HTMLDetailsElement) target.open = true;
    setActiveId(id);
    target.scrollIntoView({ block: 'start' });
  }

  const visibleSections = sections.filter(
    (section) => !section.optional || presentOptionalIds.includes(section.id),
  );

  return (
    <nav aria-label="Job detail views" className={styles.strip}>
      <ul className={styles.stripList}>
        {[{ id: contentId, label: 'All details' }, ...visibleSections].map(
          (section) => {
            const isActive = activeId === section.id;
            return (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  aria-current={isActive ? 'true' : undefined}
                  className="control-pill"
                  onClick={(event) => selectSection(event, section.id)}
                >
                  <JobActionIcon name={sectionIcons[section.id] ?? 'info'} />
                  {section.id === 'exam-updates' ? (
                    <>
                      <span className="desktop-label">{section.label}</span>
                      <span className="mobile-label">Updates</span>
                    </>
                  ) : (
                    section.label
                  )}
                </a>
              </li>
            );
          },
        )}
      </ul>
    </nav>
  );
}
