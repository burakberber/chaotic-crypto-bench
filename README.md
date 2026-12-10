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
