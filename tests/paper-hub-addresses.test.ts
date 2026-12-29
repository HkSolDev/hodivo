// The exam list page must not carry paper file addresses to the browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import PaperHubPage from '../app/papers/[examKey]/page';

test('the catalogue is given no file address', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      papers: [
        {
          id: 'p',
          examKey: 'ssc',
          slug: 'one',
          examName: 'SSC',
          title: 'One',
          year: 2024,
          questionPaperR2Url: 'https://files.hodivo.app/secret.pdf',
          answerKeyOfficialUrl: 'https://example.com/secret.pdf',
          answerKeyStatus: 'NONE',
        },
      ],
    }),
  );
  const page = await PaperHubPage({
    params: Promise.resolve({ examKey: 'ssc' }),
  });
  const seen: string[] = [];
  JSON.stringify(page, (key, value) => {
    if (key === 'papers') seen.push(JSON.stringify(value));
    return React.isValidElement(value) ? value.props : value;
  });
  assert.ok(seen.length > 0);
  assert.doesNotMatch(seen.join(), /secret\.pdf/);
});
