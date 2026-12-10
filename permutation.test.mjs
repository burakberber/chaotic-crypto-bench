import test from 'node:test'
import assert from 'node:assert/strict'
import { permute, control } from './permutation.mjs'
import { splitIndex } from './lorenz.mjs'

test('preserves all states within their original partitions and assigns fresh time indices', () => {
  const points = Array.from({ length: 101 }, (_, i) => ({ i, xyz: [i, 0, 0] }))
  const split = splitIndex(points.length)
  const result = permute(points, 42)
  assert.deepEqual(result.map(p => p.i), points.map(p => p.i))
  for (const [start, end] of [[0, split], [split, points.length]]) {
    const ids = result.slice(start, end).map(p => p.xyz[0])
    const expected = points.slice(start, end).map(p => p.i)
    assert.notDeepEqual(ids, expected)
    assert.deepEqual(ids.sort((a, b) => a - b), expected)
  }
  assert.deepEqual(result, permute(points, 42))
  assert.notDeepEqual(result, permute(points, 43))
})

test('evaluates both rules on all windows for each of 100 seeds', () => {
  const { ordered, trials, analogWins, meanAccuracy } = control()
  assert.equal(trials.length, 100)
  assert.equal(new Set(trials.map(t => t.seed)).size, 100)
  const correct = m => m.tp + m.tn
  for (const trial of [ordered, ...trials]) {
    assert.equal(trial.skipped, 0)
    for (const m of [trial.analog, trial.baseline]) {
      assert.equal(correct(m) + m.fp + m.fn, 224)
    }
  }
  assert.equal(analogWins, trials.filter(t => correct(t.analog) > correct(t.baseline)).length)
  for (const key of ['analog', 'baseline']) {
    const expected = trials.reduce((sum, t) => sum + correct(t[key]), 0) / (224 * 100)
    assert.ok(Math.abs(meanAccuracy[key] - expected) < 1e-12)
  }
})
