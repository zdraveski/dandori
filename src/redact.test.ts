import { assert, test } from 'orca/testing'
import { amendPatch } from './amend'
import type { Todo } from './model'
import { redactSecrets } from './redact'

test('redactSecrets masks Bearer tokens, vendor keys, URL creds, PEM blocks and secret assignments', () => {
  assert.equal(redactSecrets('Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), 'Authorization: Bearer [redacted]')
  assert.equal(redactSecrets('authorization: bearer abcdef0123456789xyz'), 'authorization: bearer [redacted]')
  assert.equal(redactSecrets('key sk-ant-api03-1234567890abcdef123456'), 'key [redacted]')
  assert.equal(redactSecrets('key sk-proj-abcdef1234567890abcdef'), 'key [redacted]')
  assert.equal(redactSecrets('key sk-1234567890abcdefghij1234'), 'key [redacted]')
  assert.equal(redactSecrets('ghp_1234567890abcdefghij1234567890abcd'), '[redacted]')
  assert.equal(redactSecrets('github_pat_11AAAAAA_1234567890abcdefghij'), '[redacted]')
  assert.equal(redactSecrets('xoxb-1234567890-abcdefghij'), '[redacted]')
  assert.equal(redactSecrets('AKIAIOSFODNN7EXAMPLE'), '[redacted]')
  assert.equal(redactSecrets('AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe'), '[redacted]')
  assert.equal(redactSecrets('https://alice:s3cr3tpass@example.com/repo'), 'https://alice:[redacted]@example.com/repo')
  assert.equal(redactSecrets('-----BEGIN RSA PRIVATE KEY----- MIIEowIBAAKCAQEA -----END RSA PRIVATE KEY-----'), '[redacted]')
  assert.equal(redactSecrets('api_key=supersecret99&page=2'), 'api_key=[redacted]&page=2')
  assert.equal(redactSecrets('{"api_key": "supersecret99", "ok": true}'), '{"api_key": "[redacted]", "ok": true}')
  assert.equal(redactSecrets('{\\"password\\": \\"mySecretPass1\\"}'), '{\\"password\\": \\"[redacted]\\"}')
  // Combined passes and repeated calls stay idempotent without producing [redacted]]
  assert.equal(redactSecrets('api_key=sk-1234567890abcdefghij1234'), 'api_key=[redacted]')
  assert.equal(redactSecrets('{"api_key": "sk-proj-abcdef1234567890abcdef"}'), '{"api_key": "[redacted]"}')
  assert.equal(redactSecrets('api_key=https://alice:s3cr3tpass@example.com/repo'), 'api_key=https://alice:[redacted]@example.com/repo')
  assert.equal(redactSecrets(redactSecrets('api_key=supersecret99')), 'api_key=[redacted]')
})

test('redactSecrets keeps normal prose, hyphenated identifiers and placeholders intact', () => {
  for (const safe of [
    'task-implementation-plan-for-auth',
    'disk-space-exceeded-limit',
    'flask-sqlalchemy-session-store',
    'mask-image-linear-gradient-fade',
    'password: check the docs first',
    'api_key=<your_api_key>',
    'api_key=process.env.API_KEY',
    'password=***',
    'secret=placeholder',
    'short password=abc'
  ]) {
    assert.equal(redactSecrets(safe), safe, safe)
  }
})

test('amendPatch redacts secrets in CLI appended notes', () => {
  const todo = { id: 'a', ref: 'K-1', title: 'Fix', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null } as Todo
  const patch = amendPatch(todo, { append: 'Used token ghp_1234567890abcdefghij1234567890abcd' })
  assert.equal(typeof patch, 'object')
  assert.equal((patch as Record<string, unknown>).notes, 'Used token [redacted]')
})
