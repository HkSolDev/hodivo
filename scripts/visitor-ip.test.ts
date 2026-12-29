// Which addresses share one rate limit.
import assert from 'node:assert/strict';
import test from 'node:test';
import { visitorIp } from '../src/lib/visitor-ip.js';

const of = (header: string) =>
  visitorIp({ headers: { 'cf-connecting-ip': header }, ip: '10.0.0.1' });

await test('IPv6 addresses in one /64 share a limit', () => {
  assert.equal(of('2001:db8:1:2::1'), of('2001:0DB8:1:2:ffff:ffff:ffff:ffff'));
  assert.notEqual(of('2001:db8:1:2::1'), of('2001:db8:1:3::1'));
});

await test('IPv4 stays exact and bad values fall back', () => {
  assert.notEqual(of('203.0.113.1'), of('203.0.113.2'));
  assert.notEqual(of('::ffff:203.0.113.1'), of('::ffff:203.0.113.2'));
  assert.equal(of('not-an-address'), '10.0.0.1');
  assert.equal(of('fe80::1%eth0'), '10.0.0.1');
});
