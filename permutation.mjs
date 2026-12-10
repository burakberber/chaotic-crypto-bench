import { pathToFileURL } from 'node:url'
import { shuffled } from './bench.mjs'
import { evaluate, splitIndex, trajectory } from './lorenz.mjs'

export function permute(points, seed) {
  const split = splitIndex(points.length)
  const training = shuffled(points.slice(0, split), seed)
  const holdout = shuffled(points.slice(split), seed + 10000)
  return training.concat(holdout).map((point, i) => ({ i, xyz: point.xyz }))
}

function accuracy({ tp, tn, fp, fn }) {
  return (tp + tn) / (tp + tn + fp + fn)
}

export function control() {
  const points = trajectory(6000)
  const ordered = evaluate(points)
  const trials = []
  for (let seed = 1; seed <= 100; seed++) {
    trials.push({ seed, ...evaluate(permute(points, seed)) })
  }
  const meanAccuracy = key => trials.reduce((sum, trial) => sum + accuracy(trial[key]), 0) / trials.length
  return {
    samples: points.length, ordered, trials,
    meanAccuracy: { analog: meanAccuracy('analog'), baseline: meanAccuracy('baseline') },
    analogWins: trials.filter(t => accuracy(t.analog) > accuracy(t.baseline)).length
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(control(), null, 2))
}
