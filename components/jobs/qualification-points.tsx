'use client';

import React, { useState } from 'react';
import { splitLeadAndBody } from '@/lib/jobs/format-qualification';
import styles from './qualification-points.module.css';

const SHORT_QUALIFICATION_LIMIT = 160;

function truncateAtWord(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trimEnd()}…`;
}

function PointText({ point }: { point: string }) {
  const { lead, body } = splitLeadAndBody(point);
  return lead ? (
    <>
      <strong>{lead}</strong> {body}
    </>
  ) : (
    <>{body}</>
  );
}

export function QualificationPoints({
  points: rawPoints,
  singleClassName,
  listClassName,
  collapsedClassName,
}: {
  points: string[];
  singleClassName: string;
  listClassName: string;
  collapsedClassName?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const points: string[] = [];
  for (const point of rawPoints) {
    if (points.length && /^plus$/i.test(points[points.length - 1]) && !/^(?:plus|or)$/i.test(point)) {
      points[points.length - 1] += ` ${point}`;
    } else {
      points.push(point);
    }
  }

  if (!points.length) return null;

  const totalLength = points.reduce((sum, item) => sum + item.length, 0);
  const isLong =
    points.length > 2 ||
    (points.length === 2 && totalLength > SHORT_QUALIFICATION_LIMIT) ||
    (points.length === 1 && points[0].length > SHORT_QUALIFICATION_LIMIT);

  if (!isLong) {
    if (points.length === 1) {
      return <p className={singleClassName}>{points[0]}</p>;
    }
    return (
      <ul className={listClassName}>
        {points.map((point, idx) => (
          <li key={`${idx}-${point.slice(0, 24)}`}>
            <PointText point={point} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={styles.wrap}>
      {expanded ? (
        points.length === 1 ? (
          <p className={singleClassName}>{points[0]}</p>
        ) : (
          <ul className={listClassName}>
            {points.map((point, idx) => (
              <li key={`${idx}-${point.slice(0, 24)}`}>
                <PointText point={point} />
              </li>
            ))}
          </ul>
        )
      ) : (
        <p
          className={
            collapsedClassName
              ? `${singleClassName} ${collapsedClassName}`
              : singleClassName
          }
        >
          {points[0].length > SHORT_QUALIFICATION_LIMIT ? (
            truncateAtWord(points[0], SHORT_QUALIFICATION_LIMIT)
          ) : (
            <PointText point={points[0]} />
          )}
        </p>
      )}
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        {expanded ? 'Show less' : 'Read more'}
      </button>
    </div>
  );
}
