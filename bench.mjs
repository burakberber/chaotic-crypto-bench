import { webcrypto } from 'node:crypto'
import { cpus } from 'node:os'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'

const { subtle } = webcrypto

export function workload(seed, rounds) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 1_000_000) {
    throw new RangeError('Seed must be an integer from 1 to 1000000')
  }
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 1000) {
    throw new RangeError('Rounds must be an integer from 1 to 1000')
  }
  let x = 0.1 + seed / 100_000_000
  let y = 0
  const plan = []
  for (let i = 0; i < rounds; i++) {
    const next = 1 - 1.4 * x * x + y
    y = 0.3 * x
    x = next
    const level = Math.max(0, Math.min(1, (x + 1.5) / 3))
    plan.push({ parallel: 1 + Math.round(level * 15), bytes: 256 * 2 ** Math.round(level * 8) })
  }
  return plan
}

export async function probe(key, sequence, payload) {
  const iv = new Uint8Array(12)
  new DataView(iv.buffer).setUint32(8, sequence, false)
  const algorithm = { name: 'AES-GCM', iv, tagLength: 128 }
  const encrypted = new Uint8Array(await subtle.encrypt(algorithm, key, payload))
  const decoded = await subtle.decrypt(algorithm, key, encrypted)
  const match = Buffer.from(decoded).equals(payload)
  encrypted[sequence % encrypted.length] ^= 1
  try {
    await subtle.decrypt(algorithm, key, encrypted)
    return { match, rejected: false }
  } catch (error) {
    if (error.name !== 'OperationError') throw error
    return { match, rejected: true }
  }
}

export async function run(seed, rounds) {
  return execute(seed, indexedPlan(workload(seed, rounds)))
}

function indexedPlan(plan) {
  let firstId = 0
  return plan.map(burst => {
    const indexed = { ...burst, firstId }
    firstId += burst.parallel
    return indexed
  })
}

export function shuffled(plan, seed) {
  let state = seed
  const copy = [...plan]
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const j = Math.floor((state / 2 ** 32) * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

async function execute(seed, plan) {
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const latency = []
  const errors = {}
  let probes = 0
  let mismatches = 0
  let acceptedTampering = 0
  let rejectedTampering = 0
  const start = performance.now()
  for (const { parallel, bytes, firstId } of plan) {
    const payload = Buffer.alloc(bytes, 0xa5)
    await Promise.all(Array.from({ length: parallel }, async (_, offset) => {
      const id = firstId + offset
      probes++
      const began = performance.now()
      try {
        const result = await probe(key, id, payload)
        if (!result.match) mismatches++
        if (result.rejected) rejectedTampering++
        else acceptedTampering++
      } catch (error) {
        errors[error.name] = (errors[error.name] ?? 0) + 1
      } finally {
        latency.push(performance.now() - began)
      }
    }))
  }
  const elapsed = performance.now() - start
  latency.sort((a, b) => a - b)
  const percentile = p => Number(latency[Math.ceil(p * latency.length) - 1].toFixed(3))
  return {
    seed, rounds: plan.length, node: process.version, probes, rejectedTampering, acceptedTampering,
    mismatches, errors, elapsedMs: Number(elapsed.toFixed(2)),
    probesPerSecond: Math.round(probes * 1000 / elapsed),
    latencyMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) },
    passed: rejectedTampering === probes && mismatches === 0
  }
}

export async function compare(seed, rounds) {
  const henon = indexedPlan(workload(seed, rounds))
  const plans = { henon, shuffled: shuffled(henon, seed) }
  const warmup = await execute(seed, henon.slice(0, 8))
  const pairs = []
  for (let index = 0; index < 4; index++) {
    const order = index % 2 === 0 ? ['henon', 'shuffled'] : ['shuffled', 'henon']
    const results = {}
    for (const name of order) results[name] = await execute(seed, plans[name])
    const delta = results.henon.latencyMs.p95 - results.shuffled.latencyMs.p95
    pairs.push({ order, results, p95DeltaMs: Number(delta.toFixed(3)) })
  }
  return {
    seed, rounds, node: process.version, platform: process.platform, arch: process.arch,
    cpu: cpus()[0]?.model, openssl: process.versions.openssl,
    inputBytesPerRun: henon.reduce((sum, burst) => sum + burst.parallel * burst.bytes, 0),
    warmup, pairs,
    passed: warmup.passed && pairs.every(({ results }) => results.henon.passed && results.shuffled.passed)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command = 'run', seed = '42', rounds = '64', ...extra] = process.argv.slice(2)
    if (!['plan', 'run', 'compare'].includes(command) || extra.length) {
      throw new Error('Usage: node bench.mjs [run|plan|compare] [seed] [rounds]')
    }
    const action = { plan: workload, run, compare }[command]
    const report = await action(Number(seed), Number(rounds))
    console.log(JSON.stringify(report, null, 2))
    if (report.passed === false) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
