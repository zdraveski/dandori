// Stands in for orca.exe in dandori.test.mjs: argv[2] picks the canned answer.
const [answer, ...args] = process.argv.slice(2)
const fail = (code, message, requestCode) => {
  console.log(JSON.stringify({ id: 'x', ok: false, error: { code, message, data: requestCode ? { requestCode } : {} } }))
  process.exit(1)
}
if (answer === 'ok') console.log(JSON.stringify({ ok: true, result: { pluginKey: args[3], name: args[4], result: { seen: args } } }))
else if (answer === 'invalid')
  fail('plugin_request_failed', 'local.dandori-dev answered todos.get with invalid_params: no to-do with ref ZZ-9', 'invalid_params')
else if (answer === 'unknown')
  fail('plugin_request_failed', 'local.dandori-dev answered todos.claim with unknown_method: no panel handler named todos.claim', 'unknown_method')
else if (answer === 'notloaded') fail('plugin_not_found', 'That is not a loaded development plugin.')
else if (answer === 'installed') fail('invalid_argument', 'acme.dandori is an installed plugin; Installed plugins are refused.')
else if (answer === 'refused') fail('invalid_argument', 'no')
else if (answer === 'hang') setTimeout(() => console.log('{"ok":true}'), 20000)
else {
  console.error('connect ECONNREFUSED')
  process.exit(1)
}
