import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  normalizeLoginName,
  formatRegistrationName,
  validateRegistrationName,
  validatePasswordStrength,
  getUserLoginHandle
} from './authUtils.ts';
import {
  hashPasswordScrypt,
  verifyPasswordScrypt,
  signSessionToken,
  verifySessionToken,
  parseSessionCookieFromHeader
} from '../server/authService.ts';

test('parseSessionCookieFromHeader extracts due_session cookie safely', () => {
  assert.equal(
    parseSessionCookieFromHeader('foo=bar; due_session=abc.def; theme=light'),
    'abc.def'
  );
  assert.equal(parseSessionCookieFromHeader('other=123'), null);
  assert.equal(parseSessionCookieFromHeader(undefined), null);
});

test('normalizeLoginName and formatRegistrationName handle Vietnamese spacing and casing', () => {
  assert.equal(formatRegistrationName('  Nguyễn   Văn   An  '), 'Nguyễn Văn An');
  assert.equal(normalizeLoginName('  Nguyễn   Văn   An  '), 'nguyễn văn an');
  assert.equal(normalizeLoginName('NGUYỄN VĂN AN'), normalizeLoginName('nguyễn văn an'));
});

test('validateRegistrationName accepts registered names and rejects email addresses', () => {
  const validVn = validateRegistrationName('Nguyễn Văn An');
  assert.equal(validVn.valid, true);
  assert.equal(validVn.cleaned, 'Nguyễn Văn An');

  const validHandle = validateRegistrationName('tran.kythuat_01');
  assert.equal(validHandle.valid, true);

  const rejectedEmail = validateRegistrationName('an@due.edu.vn');
  assert.equal(rejectedEmail.valid, false);
  assert.match(rejectedEmail.error || '', /email/i);

  const rejectedShort = validateRegistrationName('A');
  assert.equal(rejectedShort.valid, false);

  const rejectedHtml = validateRegistrationName('<script>alert(1)</script>');
  assert.equal(rejectedHtml.valid, false);
});

test('validatePasswordStrength enforces minimum length of 6 characters', () => {
  assert.equal(validatePasswordStrength('12345').valid, false);
  assert.equal(validatePasswordStrength('123456').valid, true);
});

test('getUserLoginHandle prefers username over name and email', () => {
  assert.equal(
    getUserLoginHandle({ username: 'Nguyễn Văn An', name: 'An', email: 'an@due.edu.vn' }),
    'Nguyễn Văn An'
  );
  assert.equal(
    getUserLoginHandle({ name: 'Trần Kỹ Thuật', email: 'tech@edu.vn' }),
    'Trần Kỹ Thuật'
  );
});

test('hashPasswordScrypt and verifyPasswordScrypt verify matching passwords and reject wrong ones', () => {
  const { salt, hash } = hashPasswordScrypt('MatKhau@2026');
  assert.ok(salt.length >= 32);
  assert.ok(hash.length >= 64);
  assert.equal(verifyPasswordScrypt('MatKhau@2026', salt, hash), true);
  assert.equal(verifyPasswordScrypt('SaiMatKhau', salt, hash), false);
});

test('signSessionToken and verifySessionToken reject tampered tokens', () => {
  const secret = crypto.randomBytes(32);
  const token = signSessionToken({ id: 'usr-123', role: 'admin' }, secret);
  const verified = verifySessionToken(token, secret);
  assert.ok(verified);
  assert.equal(verified?.sub, 'usr-123');
  assert.equal(verified?.role, 'admin');

  const tampered = token.slice(0, -2) + 'xx';
  assert.equal(verifySessionToken(tampered, secret), null);
});
