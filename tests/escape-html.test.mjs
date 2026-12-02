import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'

const { escapeHtml } = loadTs('src/lib/escape-html.ts')

test('print values encode HTML syntax and preexisting entities as literal text', () => {
  assert.equal(escapeHtml(`Carga <express> "A" & 'B'`), 'Carga &lt;express&gt; &quot;A&quot; &amp; &#39;B&#39;')
  assert.equal(escapeHtml('&lt;express&gt;'), '&amp;lt;express&amp;gt;')
  assert.equal(escapeHtml('USD 5,865.00'), 'USD 5,865.00')
  assert.equal(escapeHtml(2026), '2026')
})
