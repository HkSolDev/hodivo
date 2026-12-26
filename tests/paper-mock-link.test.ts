import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import PaperDetailPage from '../app/papers/[examKey]/[paperSlug]/page';
import sscGdPaper from '../content/exam-papers/ssc-gd-2025-02-07-shift-1.json';

test('the matched SSC GD PDF links to the available mock for the same shift', async (t) => {
  let mockAvailable = true;
  let hubAvailable = true;
  let firstSlug = sscGdPaper.slug;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.includes('/api/mock-tests/')) {
      return Response.json({
        sourcePapers: mockAvailable
          ? [
              {
                setSlug: sscGdPaper.mockSetSlug,
                questionCount: 75,
              },
            ]
          : [],
      });
    }
    if (input.endsWith('/api/papers/ssc-gd')) {
      return hubAvailable
        ? Response.json({
            papers: [{ ...sscGdPaper, slug: firstSlug }],
          })
        : new Response(null, { status: 503 });
    }
    return Response.json({
      paper: {
        ...sscGdPaper,
        answerKeyOfficialUrl: 'https://example.gov.in/answer-key.pdf',
      },
      jobs: [],
    });
  });
  const params = Promise.resolve({
    examKey: sscGdPaper.examKey,
    paperSlug: sscGdPaper.slug,
  });
  const html = renderToStaticMarkup(await PaperDetailPage({ params }));
  assert.match(html, /Try this mock test/);
  assert.match(html, /data-testid="pdf-canvas-viewer"/);
  assert.ok(
    html.indexOf('Try this mock test') < html.indexOf('pdf-canvas-viewer'),
  );
  assert.match(html, /aria-label="Zoom in"/);
  assert.match(html, /aria-label="Zoom out"/);
  assert.doesNotMatch(html, /Download PDF|Sign in to download PDF/i);
  assert.match(html, /aria-label="Paper documents"/);
  assert.equal(
    (html.match(/data-testid="pdf-canvas-viewer"/g) ?? []).length,
    1,
  );
  assert.doesNotMatch(
    html,
    /data-testid="pdf-page-indicator"|href="https:\/\/example\.gov\.in\/answer-key\.pdf"/,
  );
  assert.doesNotMatch(html, /Open question paper PDF|<iframe/);
  assert.ok(
    html.includes(`href="/mock-tests/ssc-gd/${sscGdPaper.mockSetSlug}"`),
  );
  assert.match(html, /75 of 80 questions/);
  assert.doesNotMatch(html, /Official question paper/);

  mockAvailable = false;
  const pdfOnly = renderToStaticMarkup(await PaperDetailPage({ params }));
  assert.doesNotMatch(pdfOnly, /Try this mock test/);
  assert.match(pdfOnly, /data-testid="pdf-canvas-viewer"/);

  firstSlug = 'latest-paper';
  const older = renderToStaticMarkup(await PaperDetailPage({ params }));
  assert.match(older, /Checking sign-in/);
  assert.doesNotMatch(older, /data-testid="pdf-canvas-viewer"|pdf\.min\.js/);

  hubAvailable = false;
  const hubUnavailable = renderToStaticMarkup(
    await PaperDetailPage({ params }),
  );
  assert.match(hubUnavailable, /Checking sign-in/);
  assert.doesNotMatch(hubUnavailable, /data-testid="pdf-canvas-viewer"/);
});
