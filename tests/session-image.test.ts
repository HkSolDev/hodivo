import assert from 'node:assert/strict';
import test from 'node:test';
import { publicSession } from '../src/auth/http.js';

test('public sessions only expose trusted Google profile images', () => {
  const image = 'https://lh3.googleusercontent.com/avatar';
  const session = { expiresAt: '2027-01-01T00:00:00Z', token: 'secret-token' };
  const result = publicSession({ user: { id: '1', image }, session });
  assert.equal(result?.user.image, image);
  assert.equal(JSON.stringify(result).includes(session.token), false);

  for (const user of [
    { id: '1', image: 'http://lh3.googleusercontent.com/avatar' },
    { id: '1', image: 'https://example.com/avatar' },
    { id: '1', image: 'https://googleusercontent.com.evil.test/avatar' },
    { id: '1', image: null },
    { id: '1' },
  ]) {
    const result = publicSession({ user, session });
    assert.ok(result);
    assert.equal('image' in result.user, false);
    assert.equal(JSON.stringify(result).includes(session.token), false);
  }
});
