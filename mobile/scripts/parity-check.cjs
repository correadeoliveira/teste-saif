#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "../..");
const fixturePath = path.join(root, "shared/behavior/parity_fixture.json");
const { extractWindowFeatures, windowSamples } = require("../dist-parity/features");
const { decisionScore, validateModel } = require("../dist-parity/inference");
const { analyzeMotion, validateMotionModel } = require("../dist-parity/motion");

const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const bundled = JSON.parse(fs.readFileSync(path.join(root, "mobile/assets/behavior/model.json"), "utf8"));
const canonical = JSON.parse(fs.readFileSync(path.join(root, "shared/behavior/model.json"), "utf8"));
const assert = require("node:assert/strict");
assert.equal(fixture.source, "synthetic");
assert.ok(validateModel(bundled), "invalid bundled IMU model");
assert.deepEqual(bundled, canonical, "shared and mobile models must match");
assert.deepEqual(fixture.model, bundled, "parity fixture must use the bundled model");
assert.deepEqual(fixture.feature_names, bundled.feature_names);
const feats = extractWindowFeatures(fixture.samples, fixture.feature_names);
const gappedSamples = [
    ...fixture.samples.map((sample) => ({ ...sample, clock: "sensor", gyro_age_ms: 0 })),
    ...fixture.samples.map((sample) => ({
        ...sample, t: sample.t + 6000, clock: "sensor", gyro_age_ms: null,
    })),
];
assert.equal(windowSamples(gappedSamples).length, 2);
const gyroWindows = windowSamples(gappedSamples, 2000, 0.5, 50, true);
assert.equal(gyroWindows.length, 1);
assert.deepEqual(extractWindowFeatures(gyroWindows[0], fixture.feature_names), feats);
if (feats.length !== fixture.features.length) {
    console.error("length mismatch", feats.length, fixture.features.length);
    process.exit(1);
}
let maxFeat = 0;
for (let i = 0; i < feats.length; i++) {
    maxFeat = Math.max(maxFeat, Math.abs(feats[i] - fixture.features[i]));
}
const score = decisionScore(feats, bundled);
const dScore = Math.abs(score - fixture.score);
console.log(JSON.stringify({ maxFeatDelta: maxFeat, scoreDelta: dScore, score, expected: fixture.score }));
if (!Number.isFinite(maxFeat) || !Number.isFinite(dScore) || maxFeat > 1e-5 || dScore > 1e-5) {
    console.error("parity failed");
    process.exit(1);
}
console.log("parity ok");

const motionFixture = JSON.parse(fs.readFileSync(path.join(root, "shared/behavior/motion_parity_fixture.json"), "utf8"));
const motionModel = JSON.parse(fs.readFileSync(path.join(root, "shared/behavior/motion_model.json"), "utf8"));
const bundledMotion = JSON.parse(fs.readFileSync(path.join(root, "mobile/assets/behavior/motion_model.json"), "utf8"));
assert.deepEqual(bundledMotion, motionModel);
assert.ok(validateMotionModel(bundledMotion));
assert.equal(motionFixture.source, "synthetic");
function checkMotion(samples, expected) {
    const { score, ...outcome } = analyzeMotion(samples, bundledMotion);
    const { score: expectedScore, ...expectedOutcome } = expected;
    assert.deepEqual(outcome, expectedOutcome);
    if (expectedScore !== undefined) {
        assert.ok(Number.isFinite(score) && Math.abs(score - expectedScore) < 1e-6);
    }
}
checkMotion(motionFixture.samples, motionFixture.result);
if (motionModel.version === "2.0.0") {
    const samples = motionFixture.samples.map((s) => ({ ...s, gyro_age_ms: null }));
    checkMotion(samples, motionFixture.variants.accelerometer_only);
    const rotation = samples.map((sample) => {
        const phase = sample.t * (2 * Math.PI * 1.8 / 1000);
        return { ...sample, ax: 9.80665 * Math.cos(phase), ay: 9.80665 * Math.sin(phase), az: 0 };
    });
    checkMotion(rotation, motionFixture.variants.rotation);
    checkMotion(samples.map((s) => ({ ...s, ax: 0, ay: 0, az: 0 })), motionFixture.variants.zero);
}
console.log("motion parity ok");
