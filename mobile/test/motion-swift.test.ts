import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { motionFeatures } from "../src/services/motion";
import { STANDARD_GRAVITY } from "../src/services/types";

const tmp = mkdtempSync(join(tmpdir(), "saifen-swift-"));
const executable = join(tmp, "test");
const path = "modules/saifen-motion/ios";
try {
    execFileSync("swiftc", ["-module-cache-path", join(tmp, "cache"), "-O", `${path}/MotionWindows.swift`,
        "test/MotionWindowsTest.swift", "-o", executable]);
    const run = (samples: number[][]) => JSON.parse(execFileSync(executable, {
        input: JSON.stringify(samples), encoding: "utf8",
    })) as number[][];
    const data = Array.from({ length: 400 }, (_, i) => i < 100 ? [i / 50, 0, 0, 1]
        : [i / 50, Math.sin(i * 0.17) / 10, Math.cos(i * 0.27) / 12, 1 + Math.sin(i * 0.23) * 0.2]);
    const rows = run(data);
    assert.equal(rows.length, 4);
    for (const [index, row] of rows.entries()) {
        const samples = data.slice(100 * index, 100 * (index + 1)).map(([time, x, y, z]) => ({
            t: time * 1000, ax: x * STANDARD_GRAVITY, ay: y * STANDARD_GRAVITY,
            az: z * STANDARD_GRAVITY, gx: 0, gy: 0, gz: 0,
        }));
        const values = motionFeatures(samples);
        assert.equal(row.length, 5);
        for (const [k, j] of [0, 1, 3, 4, 5].entries()) {
            assert.ok(Math.abs(values[j] - row[k]) < 1e-9, `window ${index}, feature ${j}`);
        }
    }
    assert.deepEqual(run(data.slice(0, 99)), []);
    assert.deepEqual(run([...data.slice(0, 60), ...data.slice(75, 160)]), []);
    assert.deepEqual(run(data.filter((_, i) => i % 2 === 0)), []);
    assert.deepEqual(run(data.flatMap((sample) => [sample, sample])), rows);
    console.log("Swift and TypeScript motion features agree. Gaps, cadence and duplicates OK.");
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
