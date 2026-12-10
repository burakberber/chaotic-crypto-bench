import test from 'node:test'
import assert from 'node:assert/strict'
import { tree, nearest, trajectory, experiment } from './lorenz.mjs'

test('recursive search agrees with exhaustive search at every temporal cutoff', () => {
  const points = trajectory(140)
  const index = tree(points)
  for (const q of points) {
    const cutoff = q.i - 15
    const expected = points.filter(p => p.i <= cutoff).sort((a, b) =>
      Math.hypot(...a.xyz.map((v,k) => v-q.xyz[k])) - Math.hypot(...b.xyz.map((v,k) => v-q.xyz[k])))[0]
    assert.equal(nearest(index, q, cutoff)?.point.i, expected?.i)
  }
})

test('ties select the earliest eligible sample', () => {
  const points = Array.from({length: 32}, (_, i) => ({i, xyz: [0,0,0]}))
  assert.equal(nearest(tree(points), points[31], 10).point.i, 0)
})

test('forecast windows are accounted for and training outcomes precede holdout', () => {
  const r = experiment(1000)
  assert.ok(r.librarySize - 1 + r.horizon < r.split)
  assert.ok(r.closestSampledPair.later.index - r.closestSampledPair.earlier.index >= r.gap)
  for (const matrix of [r.decision.analog, r.decision.baseline]) {
    assert.equal(Object.values(matrix).reduce((a,b) => a+b, r.decision.skipped),
      Math.floor((r.count - 1 - r.split) / r.horizon))
  }
})
