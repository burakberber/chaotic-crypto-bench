import { pathToFileURL } from 'node:url'

const interval = 0.05
const gap = 100
const horizon = 8

function velocity([x, y, z]) {
  return [10 * (y - x), x * (28 - z) - y, x * y - (8 / 3) * z]
}

function advance(p, dt) {
  const offset = (slope, step) => p.map((v, i) => v + step * slope[i])
  const a = velocity(p)
  const b = velocity(offset(a, dt / 2))
  const c = velocity(offset(b, dt / 2))
  const d = velocity(offset(c, dt))
  return p.map((v, i) => v + dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6)
}

export function trajectory(count, substeps = 5) {
  const points = []
  let state = [1, 1, 1]
  for (let i = -400; i < count; i++) {
    if (i >= 0) points.push({ i, xyz: state })
    for (let j = 0; j < substeps; j++) state = advance(state, interval / substeps)
  }
  return points
}

export function tree(points) {
  if (!points.length) return null
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  let first = Infinity
  let last = -Infinity
  for (const { i, xyz } of points) {
    first = Math.min(first, i)
    last = Math.max(last, i)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], xyz[k])
      hi[k] = Math.max(hi[k], xyz[k])
    }
  }
  const node = { lo, hi, first, last }
  if (points.length <= 12) return { ...node, points }
  const widths = hi.map((v, k) => v - lo[k])
  const axis = widths.indexOf(Math.max(...widths))
  const sorted = [...points].sort((a, b) => a.xyz[axis] - b.xyz[axis])
  const mid = Math.floor(sorted.length / 2)
  return { ...node, left: tree(sorted.slice(0, mid)), right: tree(sorted.slice(mid)) }
}

export function nearest(root, query, cutoff) {
  let best = null
  let squared = Infinity
  function bound(node) {
    return query.xyz.reduce((sum, v, k) =>
      sum + Math.max(node.lo[k] - v, v - node.hi[k], 0) ** 2, 0)
  }
  function visit(node) {
    if (!node || node.first > cutoff || bound(node) > squared) return
    if (node.points) {
      for (const p of node.points) {
        if (p.i > cutoff) continue
        const d = p.xyz.reduce((sum, v, k) => sum + (v - query.xyz[k]) ** 2, 0)
        if (d < squared || (d === squared && p.i < best.i)) {
          best = p
          squared = d
        }
      }
      return
    }
    const leftFirst = bound(node.left) <= bound(node.right)
    visit(leftFirst ? node.left : node.right)
    visit(leftFirst ? node.right : node.left)
  }
  visit(root)
  return best && { point: best, distance: Math.sqrt(squared) }
}

function level(p) {
  return Math.min(8, Math.max(0, Math.floor(p.xyz[2] / 5)))
}

function burst(band) {
  return { parallel: 1 + band, bytes: 256 * 2 ** band }
}

function describe(p) {
  return { index: p.i, timeAfterWarmup: p.i * interval, xyz: p.xyz }
}

export function experiment(count, substeps = 5) {
  const points = trajectory(count, substeps)
  const bands = points.map(level)
  const root = tree(points)
  let pair
  for (const q of points.slice(gap)) {
    const hit = nearest(root, q, q.i - gap)
    if (!pair || hit.distance < pair.distance) {
      pair = { distance: hit.distance, earlier: describe(hit.point), later: describe(q) }
    }
  }
  const a = pair.earlier.index
  const b = pair.later.index
  const available = Math.min(horizon, count - b - 1)
  const next = i => bands.slice(i + 1, i + 1 + available)
  const earlier = next(a)
  const later = next(b)
  const difference = earlier.findIndex((v, k) => v !== later[k])
  pair.followUp = { earlier, later, firstDifferentStep: difference < 0 ? null : difference + 1 }

  const split = splitIndex(count)
  return { count, substeps, interval, gap, horizon, split, librarySize: split - gap,
    initialState: [1, 1, 1], warmupTime: 20, closestSampledPair: pair,
    bandToBurst: Array.from({ length: 9 }, (_, band) => burst(band)), decision: evaluate(points) }
}

export function splitIndex(count) {
  return Math.floor(count * 0.7)
}

export function evaluate(points) {
  const count = points.length
  const bands = points.map(level)
  const split = splitIndex(count)
  const library = points.slice(0, split - gap)
  const groups = Array.from({ length: 9 }, (_, band) => library.filter(p => bands[p.i] === band))
  const trees = groups.map(tree)
  const peakAhead = i => bands.slice(i + 1, i + 1 + horizon).some(v => v >= 7)
  const majority = groups.map(group => group.filter(p => peakAhead(p.i)).length > group.length / 2)
  const scores = () => ({ tp: 0, tn: 0, fp: 0, fn: 0 })
  const analog = scores()
  const baseline = scores()
  function score(matrix, predicted, actual) {
    if (predicted) matrix[actual ? 'tp' : 'fp']++
    else matrix[actual ? 'fn' : 'tn']++
  }
  let skipped = 0
  for (let i = split; i + horizon < count; i += horizon) {
    const hit = nearest(trees[bands[i]], points[i], split - gap - 1)
    if (!hit) { skipped++; continue }
    const actual = peakAhead(i)
    score(analog, peakAhead(hit.point.i), actual)
    score(baseline, majority[bands[i]], actual)
  }
  return { analog, baseline, skipped }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [size = '6000', steps = '5', ...extra] = process.argv.slice(2)
  const count = Number(size)
  const substeps = Number(steps)
  if (extra.length || !Number.isInteger(count) || count < 1000 || count > 30000 ||
      !Number.isInteger(substeps) || substeps < 2 || substeps > 20) {
    console.error('Usage: node lorenz.mjs [samples: 1000..30000] [RK4 substeps: 2..20]')
    process.exitCode = 2
  } else console.log(JSON.stringify(experiment(count, substeps), null, 2))
}
