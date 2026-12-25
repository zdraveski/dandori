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
  assert.equal(redactSecrets('Authorization: Basic dXNlcjpwYXNzd29yZA=='), 'Authorization: Basic [redacted]')
  assert.equal(redactSecrets(redactSecrets('Authorization: Basic dXNlcjpwYXNzd29yZA==')), 'Authorization: Basic [redacted]')
})

test('redactSecrets masks prefixed snake_case env assignments while leaving mid-word keys intact', () => {
  assert.equal(redactSecrets('DB_PASSWORD=mySuperSecret12345'), 'DB_PASSWORD=[redacted]')
  assert.equal(redactSecrets('OPENAI_API_KEY=1234567890abcdef'), 'OPENAI_API_KEY=[redacted]')
  assert.equal(redactSecrets('AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'), 'AWS_SECRET_ACCESS_KEY=[redacted]')
  assert.equal(redactSecrets('STRIPE_CLIENT_SECRET=mySecretValue12345'), 'STRIPE_CLIENT_SECRET=[redacted]')
  assert.equal(redactSecrets('MY_AUTH_TOKEN=abcdef1234567890'), 'MY_AUTH_TOKEN=[redacted]')
  assert.equal(redactSecrets('JWT_SECRET=supersecretjwtvalue123'), 'JWT_SECRET=[redacted]')
  assert.equal(redactSecrets('nosecret=123456789'), 'nosecret=123456789')
  assert.equal(redactSecrets('OPENAI_API_KEY=<your_api_key>'), 'OPENAI_API_KEY=<your_api_key>')
})

test('redactSecrets masks quoted secrets with special chars, spaces, or embedded [redacted]', () => {
  assert.equal(redactSecrets('password="P@ss#w0rd!2026"'), 'password="[redacted]"')
  assert.equal(redactSecrets('password="supersecret#9999"'), 'password="[redacted]"')
  assert.equal(redactSecrets('{"api_key": "abc&def12345678"}'), '{"api_key": "[redacted]"}')
  assert.equal(redactSecrets('password="correct horse battery staple"'), 'password="[redacted]"')
  assert.equal(redactSecrets("password='P@ss#w0rd!2026'"), "password='[redacted]'")
  assert.equal(redactSecrets('{\\"password\\": \\"P@ss#w0rd!2026\\"}'), '{\\"password\\": \\"[redacted]\\"}')
  assert.equal(redactSecrets('{"api_key": "realSecret12345[redacted]"}'), '{"api_key": "[redacted]"}')
  assert.equal(redactSecrets(redactSecrets('password="P@ss#w0rd!2026"')), 'password="[redacted]"')
  assert.equal(redactSecrets(redactSecrets('{\\"password\\": \\"P@ss#w0rd!2026\\"}')), '{\\"password\\": \\"[redacted]\\"}')
  assert.equal(redactSecrets(redactSecrets('api_key=https://alice:s3cr3tpass@example.com/repo')), 'api_key=https://alice:[redacted]@example.com/repo')
})

test('redactSecrets masks non-HTTP URLs, empty-username URLs, and @ inside URL passwords', () => {
  assert.equal(redactSecrets('postgres://admin:s3cr3tP4ss@db.prod.internal:5432/app'), 'postgres://admin:[redacted]@db.prod.internal:5432/app')
  assert.equal(redactSecrets('postgresql://admin:s3cr3tP4ss@db.prod.internal:5432/app'), 'postgresql://admin:[redacted]@db.prod.internal:5432/app')
  assert.equal(redactSecrets('redis://:s3cr3tP4ss@redis.internal:6379/0'), 'redis://:[redacted]@redis.internal:6379/0')
  assert.equal(redactSecrets('mongodb+srv://user:p4ssw0rd@cluster0.example.net/db'), 'mongodb+srv://user:[redacted]@cluster0.example.net/db')
  assert.equal(redactSecrets('https://:myBasicPass123@example.com/api'), 'https://:[redacted]@example.com/api')
  assert.equal(redactSecrets('https://user:p@ssword123@example.com/repo'), 'https://user:[redacted]@example.com/repo')
  assert.equal(redactSecrets('https://example.com:8080/path'), 'https://example.com:8080/path')
  assert.equal(redactSecrets('https://example.com:8080/user@domain'), 'https://example.com:8080/user@domain')
})

test('redactSecrets avoids false-positive prose corruption after password: or secret:', () => {
  assert.equal(redactSecrets('password: validation failed on login'), 'password: validation failed on login')
  assert.equal(redactSecrets('secret: implementation detail'), 'secret: implementation detail')
  assert.equal(redactSecrets('password: supersecret'), 'password: [redacted]')
  assert.equal(redactSecrets('password: mySecretPass1'), 'password: [redacted]')
  assert.equal(redactSecrets('password=validation'), 'password=[redacted]')
  assert.equal(redactSecrets('{"password": "validation"}'), '{"password": "[redacted]"}')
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

test('redactSecrets masks prefixed *_TOKEN env vars and JSON strings with escaped quotes', () => {
  assert.equal(redactSecrets('GITHUB_TOKEN=mySecretToken123456'), 'GITHUB_TOKEN=[redacted]')
  assert.equal(redactSecrets('NPM_TOKEN=mySecretToken123456'), 'NPM_TOKEN=[redacted]')
  assert.equal(redactSecrets('API_TOKEN=mySecretToken123456'), 'API_TOKEN=[redacted]')
  assert.equal(redactSecrets('SLACK_TOKEN=mySecretToken123456'), 'SLACK_TOKEN=[redacted]')
  assert.equal(redactSecrets('{"password": "mySecretPass\\"123456"}'), '{"password": "[redacted]"}')
})
