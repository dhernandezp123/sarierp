import test from 'node:test'
import assert from 'node:assert/strict'
import { mountPage } from './page-harness.mjs'

function mountPhone(props = {}) {
  const events = []
  const all = { value: '', 'aria-label': 'Teléfono', onChange: event => events.push(event.target.value), ...props }
  const app = mountPage('src/components/ui/PhoneInput.tsx', {}, { exported: 'PhoneInput', props: all })
  app.render()
  const input = () => app.find(n => n.type === 'input')
  const type = value => { const target = { value }; input().props.onChange({ target }); return target.value }
  return { app, events, input, type }
}

test('teléfono: teclado telefónico en móvil y autocompletado tel', () => {
  const f = mountPhone()
  try {
    assert.equal(f.input().props.type, 'tel')
    assert.equal(f.input().props.inputMode, 'tel')
    assert.equal(f.input().props.autoComplete, 'tel')
  } finally { f.app.cleanup() }
})

test('teléfono: descarta letras y símbolos al escribir o pegar, conserva separadores', () => {
  const f = mountPhone()
  try {
    assert.equal(f.type('+504 2553-0000'), '+504 2553-0000')
    assert.equal(f.type('+1 (305) 000-0000'), '+1 (305) 000-0000')
    assert.equal(f.type('2553-0000 / 2553-0001'), '2553-0000 / 2553-0001')
    assert.equal(f.type('9a9b9c'), '999')
    assert.equal(f.type('Tel: +504 9999.8888 ext#2'), ' +504 9999.8888 2')
    assert.equal(f.type('+504\t9999\n8888'), '+504 9999 8888')
    assert.deepEqual(f.events, ['+504 2553-0000', '+1 (305) 000-0000', '2553-0000 / 2553-0001', '999', ' +504 9999.8888 2', '+504 9999 8888'])
  } finally { f.app.cleanup() }
})

test('teléfono: respeta autoComplete explícito y no permite sobrescribir el tipo', () => {
  const f = mountPhone({ autoComplete: 'off', type: 'text', inputMode: 'text' })
  try {
    assert.equal(f.input().props.autoComplete, 'off')
    assert.equal(f.input().props.type, 'tel')
    assert.equal(f.input().props.inputMode, 'tel')
  } finally { f.app.cleanup() }
})

test('número: teclado decimal solo cuando el campo no admite negativos', () => {
  for (const [min, expected] of [[0, 'decimal'], ['0', 'decimal'], ['0.01', 'decimal'], [1, 'decimal'], [undefined, undefined], ['-5', undefined], ['', undefined]]) {
    const app = mountPage('src/components/ui/NumberInput.tsx', {}, { exported: 'NumberInput', props: { value: '', min, 'aria-label': 'Valor' } })
    try { app.render(); assert.equal(app.find(n => n.type === 'input').props.inputMode, expected, `min=${min}`) } finally { app.cleanup() }
  }
  const app = mountPage('src/components/ui/NumberInput.tsx', {}, { exported: 'NumberInput', props: { value: '', min: 0, inputMode: 'numeric', 'aria-label': 'Valor' } })
  try { app.render(); assert.equal(app.find(n => n.type === 'input').props.inputMode, 'numeric') } finally { app.cleanup() }
})
