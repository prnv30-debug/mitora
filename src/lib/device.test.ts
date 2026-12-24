import test from 'node:test';
import assert from 'node:assert/strict';
import { describeUserAgent, formatSessionTime, sanitizeUserAgent } from './device.ts';

const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FIREFOX_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0';
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';

test('describeUserAgent labels common browsers and operating systems', () => {
  assert.equal(describeUserAgent(CHROME_MAC), 'Chrome on macOS');
  assert.equal(describeUserAgent(SAFARI_IPHONE), 'Safari on iPhone');
  assert.equal(describeUserAgent(FIREFOX_WINDOWS), 'Firefox on Windows');
  assert.equal(describeUserAgent(EDGE_WINDOWS), 'Edge on Windows');
  assert.equal(describeUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile'), 'Chrome on Android');
  assert.equal(describeUserAgent(null), 'Unknown device');
  assert.equal(describeUserAgent('curl/8.0'), 'Browser on Unknown OS');
});

test('sanitizeUserAgent strips control characters and caps length', () => {
  assert.equal(sanitizeUserAgent('  foo\u0000\n\tbar  '), 'foo bar');
  assert.equal(sanitizeUserAgent(''), null);
  assert.equal(sanitizeUserAgent(null), null);
  assert.equal(sanitizeUserAgent('x'.repeat(700))?.length, 512);
});

test('formatSessionTime is deterministic UTC output', () => {
  assert.equal(formatSessionTime('2026-12-24T15:05:00.000Z'), 'Dec 24, 3:05 PM UTC');
});
