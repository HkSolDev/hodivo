import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyReply } from 'fastify';
import {
  normalizeJobLocations,
  publicJobPresentation,
} from '../src/lib/public-job-presentation.js';
import { handleJobDetail } from '../src/routes/job-detail.js';

function fakeReply() {
  const state = {
    code: 200,
    headers: new Map<string, string>(),
    body: undefined as unknown,
  };
  const reply = {
    header(name: string, value: string) {
      state.headers.set(name, value);
      return reply;
    },
    code(status: number) {
      state.code = status;
      return reply;
    },
    send(payload: unknown) {
      state.body = payload;
      return reply;
    },
  };
  return { reply: reply as unknown as FastifyReply, state };
}

test('normalizeJobLocations filters non-arrays and blank/non-string entries', () => {
  assert.deepEqual(normalizeJobLocations('Delhi'), []);
  assert.deepEqual(normalizeJobLocations({ city: 'Delhi' }), []);
  assert.deepEqual(normalizeJobLocations(null), []);
  assert.deepEqual(normalizeJobLocations(undefined), []);
  assert.deepEqual(
    normalizeJobLocations(['  Delhi ', '', 42, null, 'All India  ']),
    ['Delhi', 'All India'],
  );
});

test('normalizeJobLocations removes exact duplicates and redundant broader regions', () => {
  assert.deepEqual(
    normalizeJobLocations(['Ahmedabad, Gujarat', 'Gujarat']),
    ['Ahmedabad, Gujarat'],
  );
  assert.deepEqual(
    normalizeJobLocations(['Gujarat', 'Ahmedabad, Gujarat']),
    ['Ahmedabad, Gujarat'],
  );
  assert.deepEqual(normalizeJobLocations(['Delhi', 'delhi']), ['Delhi']);
  assert.deepEqual(
    normalizeJobLocations(['Ahmedabad, Gujarat', 'Surat, Gujarat']),
    ['Ahmedabad, Gujarat', 'Surat, Gujarat'],
  );
  assert.deepEqual(normalizeJobLocations(['New Delhi', 'Delhi']), [
    'New Delhi',
    'Delhi',
  ]);
});

test('publicJobPresentation normalizes reviewedDetails.locations', () => {
  const presented = publicJobPresentation({
    postName: 'Example Post',
    source: {
      url: 'https://ssc.gov.in/notice',
      notificationPdfUrl: null,
      officialSiteUrl: null,
      applyUrl: null,
    },
    reviewedDetails: {
      locations: 'All India',
    },
  });
  assert.deepEqual(
    (presented.reviewedDetails as { locations: unknown }).locations,
    [],
  );
});

test('handleJobDetail heals malformed cached reviewedDetails.locations', async () => {
  const { reply, state } = fakeReply();
  await handleJobDetail('test-job-1', reply, undefined, async () => {
    return {
      id: 'test-job-1',
      reviewedDetails: {
        locations: { state: 'UP' },
      },
    } as never;
  });
  assert.equal(state.code, 200);
  assert.deepEqual(
    (state.body as { reviewedDetails: { locations: unknown } }).reviewedDetails
      .locations,
    [],
  );
});
