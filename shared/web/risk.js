/** Quantil por interpolação linear sobre um array já ordenado. */
function quantile(sorted, f) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * f;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function riskCuts(points) {
  if (!Array.isArray(points) || points.length === 0) return null;

  const weights = [];
  for (const p of points) {
    const w = p[2];
    if (typeof w === "number" && Number.isFinite(w)) weights.push(w);
  }
  if (weights.length === 0) return null;

  weights.sort((a, b) => a - b);
  const n = weights.length;

  return {
    p50: quantile(weights, 0.50),
    p70: quantile(weights, 0.70),
    p80: quantile(weights, 0.80),
    p90: quantile(weights, 0.90),
    p95: quantile(weights, 0.95),
    p97: quantile(weights, 0.97),
    p99: quantile(weights, 0.99),
    min: weights[0],
    max: weights[n - 1],
  };
}
