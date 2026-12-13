import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { failureHtml } from './failure'

const coded = (code: string, message: string): Error => Object.assign(new Error(message), { code })

test('a refusal the worker worded for the user is shown as a sentence', () => {
  assert.equal(failureHtml(coded('invalid_params', 'title is too long'), 'The change could not be saved.', true), '<span>Title is too long.</span>')
  assert.equal(failureHtml(coded('conflict', 'That name is taken.'), 'x', false), '<span>That name is taken.</span>')
})

test('anything else is a plain sentence, the raw text under Details, and Retry when asking again is safe', () => {
  const html = failureHtml(coded('timeout', 'request <todos.update> timed out'), 'The change could not be saved.', true)
  assert.match(html, /^<span>The change could not be saved\.<\/span>/)
  assert.match(html, /<button class="text-btn" type="button" data-action="retry">Retry<\/button>/)
  assert.match(html, /<details><summary>Details<\/summary>request &lt;todos\.update&gt; timed out<\/details>$/)
  assert.ok(!failureHtml(new Error('boom'), 'x', false).includes('data-action="retry"'))
  assert.equal(failureHtml('nothing', 'Could not load.', false), '<span>Could not load.</span>')
  assert.ok(!failureHtml(coded('invalid_params', 'no'), 'x', true).includes('retry'), 'the same input is refused again')
})

test('app: failures offer Retry only where sending twice does no harm', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /case 'retry':/)
  assert.match(app, /retriable\(\(\) => own\(orca\.plugin\.request\('todos\.update'/)
  assert.match(app, /retriable\(\(\) => own\(orca\.plugin\.request\('todos\.move'/)
  assert.ok(!/retriable\(\(\) => (own\()?orca\.plugin\.request\('(todos\.add|todos\.start|sessions\.send|projects\.add)'/.test(app))
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) assert.match(await readFile(page, 'utf8'), /<div id="error" class="error" role="alert" hidden><\/div>/)
})
