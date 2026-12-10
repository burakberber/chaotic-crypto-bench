import test from 'node:test'
import assert from 'node:assert/strict'
import { workload, run, shuffled, compare } from './bench.mjs'

test('replays identical bursts for the same seed', () => {
  assert.deepEqual(workload(42, 100), workload(42, 100))
})

test('neighboring initial states diverge', () => {
  const first = workload(42, 64)
  const second = workload(43, 64)
  assert.deepEqual(first[0], second[0])
  assert.notDeepEqual(first, second)
})

test('bounds burst size and payload size', () => {
  for (const seed of [1, 42, 500000, 1000000]) {
    for (const { parallel, bytes } of workload(seed, 1000)) {
      assert.ok(parallel >= 1 && parallel <= 16)
      assert.ok(bytes >= 256 && bytes <= 65536)
    }
  }
})

test('rejects invalid inputs before allocating work', () => {
  for (const args of [[0, 1], [1.5, 1], [1, 0], [1, 1001], [NaN, 2]]) {
    assert.throws(() => workload(...args), RangeError)
  }
})

test('authenticates every round trip and rejects each modified message', async () => {
  const report = await run(42, 4)
  assert.equal(report.probes, workload(42, 4).reduce((sum, row) => sum + row.parallel, 0))
  assert.equal(report.rejectedTampering, report.probes)
  assert.equal(report.acceptedTampering, 0)
  assert.equal(report.mismatches, 0)
  assert.deepEqual(report.errors, {})
  assert.equal(report.passed, true)
})

test('shuffle reorders whole bursts reproducibly and leaves its input intact', () => {
  const plan = Object.freeze(workload(42, 64))
  const control = shuffled(plan, 42)
  assert.notDeepEqual(control, plan)
  assert.deepEqual(control, shuffled(plan, 42))
  assert.deepEqual(control.map(burst => plan.indexOf(burst)).sort((a, b) => a - b),
    Array.from(plan.keys()))
})

test('each pair alternates execution order and performs the same checks', async () => {
  const report = await compare(42, 4)
  const plan = workload(42, 4)
  const probes = plan.reduce((n, burst) => n + burst.parallel, 0)
  assert.equal(report.inputBytesPerRun, plan.reduce((n, b) => n + b.parallel * b.bytes, 0))
  assert.equal(report.passed, true)
  assert.deepEqual(report.pairs.map(pair => pair.order[0]), ['henon', 'shuffled', 'henon', 'shuffled'])
  for (const { results } of report.pairs) {
    for (const run of Object.values(results)) {
      assert.equal(run.probes, probes)
      assert.equal(run.rejectedTampering, probes)
    }
  }
})
