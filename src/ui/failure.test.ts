import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { errorBannerHtml, failureHtml } from './failure'

const coded = (code: string, message: string): Error => Object.assign(new Error(message), { code })

test('a refusal the worker worded for the user is shown as a sentence with a dismiss control', () => {
  assert.match(failureHtml(coded('invalid_params', 'title is too long'), 'The change could not be saved.', true), /^<div class="error-body"><span>Title is too long\.<\/span><\/div><button[^>]*data-action="error-dismiss"/)
  assert.match(failureHtml(coded('conflict', 'That name is taken.'), 'x', false), /^<div class="error-body"><span>That name is taken\.<\/span><\/div><button[^>]*data-action="error-dismiss"/)
  assert.match(errorBannerHtml('Something failed'), /^<div class="error-body"><span>Something failed<\/span><\/div><button[^>]*data-action="error-dismiss"/)
})

test('anything else is a plain sentence, the raw text under Details, and Retry when asking again is safe', () => {
  const html = failureHtml(coded('timeout', 'request <todos.update> timed out'), 'The change could not be saved.', true)
  assert.match(html, /^<div class="error-body"><span>The change could not be saved\.<\/span>/)
  assert.match(html, /<button class="text-btn" type="button" data-action="retry">Retry<\/button>/)
  assert.match(html, /<details><summary>Details<\/summary>request &lt;todos\.update&gt; timed out<\/details><\/div><button[^>]*data-action="error-dismiss"/)
  assert.ok(!failureHtml(new Error('boom'), 'x', false).includes('data-action="retry"'))
  assert.match(failureHtml('nothing', 'Could not load.', false), /^<div class="error-body"><span>Could not load\.<\/span><\/div>/)
  assert.ok(!failureHtml(coded('invalid_params', 'no'), 'x', true).includes('retry'), 'the same input is refused again')
})

test('permission-denied errors surface recovery instructions inline instead of collapsed details, with Retry when safe', () => {
  for (const code of ['capability_denied', 'consent_required', 'not_permitted']) {
    const worded = failureHtml(coded(code, 'orca denied terminal permission'), 'Could not start the agent.', true)
    assert.match(worded, /^<div class="error-body"><span>Orca denied terminal permission\.<\/span>/)
    assert.match(worded, /data-action="retry">Retry<\/button>/)
    assert.ok(!worded.includes('<details>'), `${code} worded message renders inline, not in <details>`)

    const bare = failureHtml(coded(code, 'EACCES'), 'Could not start the agent.', true)
    assert.match(bare, /^<div class="error-body"><span>Could not start the agent\. Allow Dandori its permissions in Orca, then try again\.<\/span>/)
    assert.match(bare, /data-action="retry">Retry<\/button>/)
    assert.ok(!bare.includes('<details>'), `${code} bare message appends Orca hint inline without <details>`)

    const noRetry = failureHtml(coded(code, 'access denied'), 'Could not start the agent.', false)
    assert.ok(!noRetry.includes('data-action="retry"'), `${code} omits Retry when again is false`)
  }
})

test('app: failures offer Retry only where sending twice does no harm', async () => {
  const app = await readUiApp()
  assert.match(app, /case 'retry':/)
  assert.match(app, /retriable\(\(\) => own\(orca\.plugin\.request\('todos\.update'/)
  assert.match(app, /retriable\(\(\) => own\(orca\.plugin\.request\('todos\.move'/)
  assert.ok(!/retriable\(\(\) => (own\()?orca\.plugin\.request\('(todos\.add|todos\.start|sessions\.send|projects\.add)'/.test(app))
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) assert.match(await readFile(page, 'utf8'), /<div id="error" class="error" role="alert" hidden><\/div>/)
})
