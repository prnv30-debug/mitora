import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  formatTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  totpAtStep,
  totpCode,
  verifyTotpCode,
} from './totp.ts';

const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

test('base32 round-trips arbitrary bytes and rejects invalid input', () => {
  const bytes = Buffer.from([0, 1, 31, 32, 127, 128, 254, 255, 42]);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.equal(base32Decode('not base32!'), null);
  assert.equal(formatTotpSecret('ABCDEFGH'), 'ABCD EFGH');
});

test('TOTP matches RFC 6238 SHA-1 vectors', () => {
  const vectors: Array<[number, string]> = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ];
  for (const [timeSec, expected] of vectors) {
    assert.equal(totpCode(RFC_SECRET, timeSec * 1000), expected);
    assert.equal(totpAtStep(RFC_SECRET, Math.floor(timeSec / 30)), expected);
  }
});

test('TOTP verification accepts adjacent steps and rejects stale or replayed steps', () => {
  const nowMs = 1234567890000;
  const step = Math.floor(nowMs / 30000);
  const previous = totpAtStep(RFC_SECRET, step - 1)!;
  const current = totpAtStep(RFC_SECRET, step)!;
  const next = totpAtStep(RFC_SECRET, step + 1)!;
  assert.equal(verifyTotpCode(RFC_SECRET, previous, { nowMs }), step - 1);
  assert.equal(verifyTotpCode(RFC_SECRET, current, { nowMs }), step);
  assert.equal(verifyTotpCode(RFC_SECRET, next, { nowMs }), step + 1);
  assert.equal(verifyTotpCode(RFC_SECRET, current, { nowMs, afterStep: step }), null);
  assert.equal(verifyTotpCode(RFC_SECRET, current, { nowMs, afterStep: step - 1 }), step);
  assert.equal(verifyTotpCode(RFC_SECRET, 'abcdef', { nowMs }), null);
  assert.equal(verifyTotpCode(RFC_SECRET, '000000', { nowMs, window: 0 }) === null || current === '000000', true);
});

test('generated secrets and recovery codes have expected shape', () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(base32Decode(secret)?.length, 20);
  assert.equal(totpCode(secret)?.length, 6);
  assert.equal(totpCode('not-base32-0'), null);
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const code of codes) assert.match(code, /^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
});

test('recovery codes normalize and hash without storing plaintext', () => {
  const [code] = generateRecoveryCodes(1);
  const normalized = normalizeRecoveryCode(code!.toLowerCase().replace('-', ' '));
  assert.equal(normalized, code!.replace('-', ''));
  assert.equal(hashRecoveryCode(code!), hashRecoveryCode(` ${normalized} `));
  assert.notEqual(hashRecoveryCode(code!), normalized);
  assert.equal(normalizeRecoveryCode('short'), null);
  assert.equal(normalizeRecoveryCode('0000-0000'), null);
});

test('otpauth URI includes issuer, account label, and fixed parameters', () => {
  const uri = buildOtpauthUri({ secret: 'ABCDEF', accountName: 'a+b@example.test', issuer: 'Mitora' });
  assert.equal(
    uri,
    'otpauth://totp/Mitora:a%2Bb%40example.test?secret=ABCDEF&issuer=Mitora&algorithm=SHA1&digits=6&period=30',
  );
});
