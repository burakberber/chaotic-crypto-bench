# Chaotic Crypto Bench

Replay bursts of local AES-256-GCM operations and measure how latency changes under load. Each probe encrypts a payload, verifies the decrypted bytes, flips one bit in the sealed message, and checks that decryption rejects it.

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
