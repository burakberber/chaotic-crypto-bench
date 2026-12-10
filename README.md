# Chaotic Crypto Bench

Replay bursts of local AES-256-GCM operations and measure how latency changes under load. Each probe encrypts a payload, verifies the decrypted bytes, flips one bit in the sealed message, and checks that decryption rejects it.

## Data engineering use cases

**Choosing a runtime for an encrypted ingestion worker.** Before upgrading Node.js or changing worker hardware, run `node bench.mjs run 42 256` on both configurations. Repeat across fresh processes with the same seed, CPU limits, and background load. Compare p95 latency and probes per second, and check that every modified message was rejected. One probe includes encryption, decryption, and a tamper check. Measure broker reads, deserialization, and storage writes separately before setting an end-to-end ingestion budget.

**Investigating slow micro-batches.** Two ingestion windows can carry the same total bytes and still have different latency. Run `node bench.mjs compare 42 256` to see whether the order of identical bursts changes the crypto stage’s p95 on your worker. To apply this to a backfill, capture batch sizes and concurrency from the job, adapt the schedule to those measurements, and repeat the paired comparison. Record queue depth and sink latency alongside the job so you can tell where time accumulates.

**Evaluating an early warning for consumer lag.** The Lorenz and permutation experiments provide a synthetic example of testing whether recent states can predict a burst. For a stream processor, a candidate state could include arrival rate, processing rate, and backlog. Define an actionable event, such as lag exceeding the service target within the next five minutes. Build the historical library from earlier data, leave a gap at least as long as the forecast horizon, and evaluate on a later period. Compare missed breaches at the same false-alert rate against a simple rule that carries the current lag trend forward. This application requires timestamped pipeline metrics and a replay adapter. The synthetic accuracy figures below apply only to the simulated trajectory.

## Run

Requires Node.js 22 or later. No dependencies or network access required.

```sh
node bench.mjs run 42 64
node --test bench.test.mjs
```

The arguments are the seed (1–1,000,000) and number of bursts (1–1,000). Each burst starts up to 16 concurrent probes and waits for all of them before starting the next. The JSON report includes throughput, per-probe latency percentiles, unexpected errors, plaintext mismatches, and counts of accepted and rejected modifications. Latency includes queueing and all three cryptographic calls. Exit codes are 0 for a clean run, 1 for a failed check, and 2 for an invalid command or setup failure.

## Where chaos enters

The workload follows the Hénon map, starting at x = 0.1 + seed / 100,000,000 and y = 0. Each step sets the next x to 1 − 1.4x² + y and the next y to 0.3x. The new x selects the concurrency and payload size for that burst. To see sensitivity to initial conditions, compare two schedules whose starting x values differ by just 0.00000001.

```sh
node bench.mjs plan 42 64 > plan-42.json
node bench.mjs plan 43 64 > plan-43.json
diff -u plan-42.json plan-43.json
```

Reusing a seed replays the workload. Timings depend on the machine, runtime, and other activity. Web Crypto generates a fresh key for every run, and each probe uses a unique counter nonce under that key. The chaotic sequence controls scheduling only.

A passing run means the sampled round trips and single-bit tamper checks behaved as expected. It measures the local implementation under this workload and provides no estimate of cryptographic strength.

## Does burst order affect tail latency?

```sh
node bench.mjs compare 42 256 > my-run.json
```

The control uses a seeded Fisher–Yates shuffle of the Hénon bursts. Each burst keeps its payload size, concurrency, and probe IDs, so the same bytes are flipped in both schedules. After one warm-up of up to eight bursts, the benchmark runs four pairs, alternating which schedule goes first. Each run uses a fresh AES key. The report records the runtime, CPU, individual runs, and paired differences.

One run on an Apple M2 Ultra with Node.js v24.22.3 produced these per-probe p95 latencies. Each schedule processed 2,506 probes and 41,220,608 plaintext bytes per run.

| Pair | First schedule | Hénon (ms) | Shuffled (ms) | Hénon minus shuffled (ms) |
| --- | --- | ---: | ---: | ---: |
| 1 | Hénon | 0.518 | 0.498 | +0.020 |
| 2 | Shuffled | 0.483 | 0.513 | −0.030 |
| 3 | Hénon | 0.493 | 0.489 | +0.004 |
| 4 | Shuffled | 0.459 | 0.438 | +0.021 |

The difference changed sign across pairs. These four pairs on one machine give no clear evidence that Hénon ordering consistently increases p95. Both schedules rejected every modified message. The comparison covers one seed and one permutation, with payload size and concurrency varying together. Repeat with several seeds and independent process launches before drawing a performance conclusion. [Full sample report](./sample-run.json)

## Can a close return warn of an upcoming burst?

```sh
node lorenz.mjs 6000 5
node lorenz.mjs 6000 10
node --test
```

The Lorenz experiment uses σ = 10, ρ = 28, β = 8/3 and starts at (1, 1, 1). Fourth-order Runge–Kutta advances the system for 20 time units of warm-up, then records a state every 0.05 units. The second argument controls integration substeps per sample.

**Recurrence.** A recursive k-d tree splits the widest coordinate at its median. The search prunes a branch if its bounding box cannot beat the best Euclidean distance or all its samples are too recent. Each query considers only earlier points at least 5 simulated time units away. In the sample run the closest pair occurred at 102.50 and 255.65 after warm-up, at a distance of 0.02437. The following eight load bands matched. This is a minimum over sampled points. Halving the integration step changed the closest pair and its distance (0.03407), so the specific return times are sensitive to numerical integration.

**Decision hypothesis.** If a recent state resembles a historical state in the same load band, use the historical continuation to flag an upcoming high-load window. Here the band is floor(z / 5), clipped to 0–8. A band maps to 1 + band parallel probes of 256 × 2^band bytes each. An alert means band 7 or higher occurs in the next eight samples. These are simulated workloads; this experiment does not run AES operations or change resource allocation.

**Evaluation.** The final 30% of the trajectory is held out. For each non-overlapping eight-step forecast window, the model searches a fixed historical library ending more than 100 samples before the first forecast. Its control predicts the most frequent historical outcome for the same current band. Both methods see the same historical outcomes. The closest pair above is a retrospective observation. Each forecast selects its own neighbor using only the historical library.

| Rule | Correct alerts | Correct quiet windows | False alerts | Missed bursts |
| --- | ---: | ---: | ---: | ---: |
| Nearest historical state | 112 | 108 | 2 | 2 |
| Historical majority for current band | 78 | 91 | 19 | 36 |

Both rules covered all 224 windows. With ten integration substeps, the nearest-state rule missed one burst and issued one false alert; the baseline missed 33 and issued 16 false alerts. Both runs share the same deterministic equations and initial condition. To test a capacity decision on a real service, define the cost of a missed burst and a false alarm, use features available before each decision, and evaluate against observed future load on an untouched time period. [Sample states and confusion matrices](./lorenz-sample.json)

## What happens when temporal order is removed?

```sh
node permutation.mjs > permutation-report.json
node --test permutation.test.mjs
```

This negative control takes the same 6,000 Lorenz states and independently shuffles the training and holdout partitions. Each point receives its new time index, and future-burst labels are recomputed in that order. Both forecasting rules use the same evaluator as the ordered experiment. The report includes the confusion matrices for seeds 1 through 100.

| Accuracy across 224 forecast windows per trial | Nearest state | Current-band majority |
| --- | ---: | ---: |
| Original trajectory | 98.21% | 75.45% |
| Mean over 100 permutations | 54.75% | 64.31% |

The nearest-state rule won 0 of the 100 shuffled trials. Shuffling preserves individual states but changes both persistence and the frequency of high-load windows. Compare the two rules within each condition. This control alone cannot distinguish chaotic dynamics from ordinary temporal correlation.
