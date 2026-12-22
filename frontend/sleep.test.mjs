import test from 'node:test'
import assert from 'node:assert/strict'
import { sleepFields, sleepHours } from './src/sleep.ts'

test('every minute through 24 hours survives a round trip', () => {
  for (let total = 0; total <= 1440; total++) {
    assert.equal(sleepHours(sleepFields(total / 60)), total / 60)
  }
  assert.deepEqual(sleepFields(455 / 60), { hours: '7', minutes: '35' })
  assert.equal(sleepHours({ hours: '7', minutes: '35' }), 455 / 60)
  assert.equal(sleepHours({ hours: '', minutes: '05' }), 5 / 60)
  assert.equal(sleepHours({ hours: '0', minutes: '' }), 0)
  assert.equal(sleepHours(sleepFields(null), 7.5), null)
  assert.equal(sleepHours(sleepFields(7.5831), 7.5831), 7.5831)
})

test('invalid input cannot roll into the next hour or day', () => {
  for (const [hours, minutes] of [['7','60'], ['7','-1'], ['7','1.5'], ['7.5',''], ['24','01'], ['25',''], ['','1e1']]) {
    assert.ok(Number.isNaN(sleepHours({ hours, minutes })))
  }
})
