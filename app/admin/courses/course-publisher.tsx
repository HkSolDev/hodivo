'use client';

import { useState } from 'react';
import styles from '../../advertise/advertise.module.css';

export type LiveCourse = {
  id: string;
  name: string;
  published: boolean;
  topics: number;
  videos: number;
};
type Change = {
  id: string;
  name: string;
  status: string;
  published: boolean;
  topicsAdded: number;
  topicsRemoved: number;
  videosAdded: number;
  videosRemoved: number;
};
type Preview = {
  file: string;
  courses: Change[];
  removes: boolean;
  removalKey: string;
};

const STATUS: Record<string, string> = {
  new: 'New course',
  removed: 'Will be deleted',
  published: 'Will go live',
  unpublished: 'Will be hidden',
  kept: 'Updated',
};

export function CoursePublisher({
  initialCourses,
}: {
  initialCourses: LiveCourse[] | null;
}) {
  const [courses, setCourses] = useState(initialCourses);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  async function send(path: string, body: string) {
    const res = await fetch(`/api/admin/government-prep${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    // The live courses changed: show the new list and ask again.
    if (res.status === 409) {
      setPreview({ ...data, file: body });
      setConfirmed(false);
    }
    setErrors((data.errors ?? []).slice(0, 20));
    throw new Error(data.error ?? `Request failed (${res.status}).`);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setErrors([]);
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Something failed.');
    } finally {
      setBusy(false);
    }
  }

  function check(picked: File) {
    setPreview(null);
    setConfirmed(false);
    return run(async () => {
      let file: string;
      try {
        file = JSON.stringify(JSON.parse(await picked.text()));
      } catch {
        throw new Error('That file is not valid JSON.');
      }
      setPreview({ ...(await send('/preview', file)), file });
    });
  }

  function publish({ file, removalKey }: Preview) {
    return run(async () => {
      await send(removalKey ? `?confirmRemovals=${removalKey}` : '', file);
      setPreview(null);
      setMessage('Published.');
      const res = await fetch('/api/admin/government-prep', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) setCourses((await res.json()).courses);
    });
  }

  return (
    <div className={`container ${styles.page}`}>
      <header>
        <h1>Courses</h1>
        <p className={styles.subtitle}>
          Upload the full course file. It replaces every course on the site.
        </p>
      </header>

      <label className="button button-secondary">
        Choose course file
        <input
          type="file"
          accept="application/json,.json"
          hidden
          disabled={busy}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            // Cleared so that choosing the same fixed file checks it again.
            event.target.value = '';
            if (picked) void check(picked);
          }}
        />
      </label>

      <p role="status">{busy ? 'Working…' : message}</p>
      {errors.length > 0 && (
        <ul className={styles.paymentAlert}>
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}

      {preview && (
        <section>
          <h2>What will change</h2>
          <ul className={styles.adminList}>
            {preview.courses.map((course) => (
              <li className={styles.adminCard} key={course.id}>
                <strong>{course.name}</strong>
                <p className={styles.subtitle}>
                  {STATUS[course.status]}
                  {course.published ? '' : ' · draft'} · topics +
                  {course.topicsAdded} −{course.topicsRemoved} · videos +
                  {course.videosAdded} −{course.videosRemoved}
                </p>
              </li>
            ))}
          </ul>
          {preview.removes && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />{' '}
              I understand this removes content students can see now.
            </label>
          )}
          <p>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || (preview.removes && !confirmed)}
              onClick={() => void publish(preview)}
            >
              Publish
            </button>
          </p>
        </section>
      )}

      <h2>On the site now</h2>
      {courses === null ? (
        <p role="alert">Could not load the current courses.</p>
      ) : (
        <ul className={styles.adminList}>
          {courses.map((course) => (
            <li className={styles.adminCard} key={course.id}>
              <strong>{course.name}</strong>
              <p className={styles.subtitle}>
                {course.published ? 'Published' : 'Draft'} · {course.topics}{' '}
                topics · {course.videos} videos
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
