import Foundation

// Core Motion's recorder supplies 50 Hz in g. Never bridge XYZ samples or
// timestamps to JS. Keep one non-overlapping window and return five features.
struct MotionWindows {
  private typealias Vector = SIMD3<Double>
  private static let size = 100
  private var samples: [Vector] = []
  private var previous: Double?
  private var first: Double = 0
  private(set) var features: [[Double]] = []

  mutating func append(time: Double, x: Double, y: Double, z: Double) {
    guard time.isFinite, x.isFinite, y.isFinite, z.isFinite else {
      previous = nil
      samples.removeAll(keepingCapacity: true)
      return
    }
    if let previous {
      if time <= previous { return }
      // Discard partial windows on gaps or a cadence incompatible with 50 Hz.
      if !(0.012...0.030).contains(time - previous) {
        samples.removeAll(keepingCapacity: true)
      }
    }
    previous = time
    if samples.isEmpty { first = time }
    samples.append(Vector(x, y, z) * 9.80665)
    guard samples.count == Self.size else { return }
    defer { samples.removeAll(keepingCapacity: true) }
    guard (1.94...2.02).contains(time - first) else { return }
    features.append(Self.extract(samples))
  }

  // Same definitions as motionFeatures in mobile/src/services/motion.ts.
  // The recorder has no gyro. An absent gyro must not become a zero reading.
  private static func extract(_ values: [Vector]) -> [Double] {
    func dot(_ a: Vector, _ b: Vector) -> Double {
      a.x * b.x + a.y * b.y + a.z * b.z
    }
    let n = Double(values.count)
    let center = values.reduce(Vector.zero, +) / n
    let magnitudes = values.map { sqrt(dot($0, $0)) }
    let mean = magnitudes.reduce(0, +) / n
    let variance = magnitudes.reduce(0.0) { $0 + ($1 - mean) * ($1 - mean) } / n
    let dynamic = values.map { $0 - center }
    let energy = dynamic.reduce(0.0) { $0 + dot($1, $1) }
    var jerk = 0.0
    for i in 1..<values.count {
      let delta = dynamic[i] - dynamic[i - 1]
      jerk += dot(delta, delta)
    }
    var peak = 0.0
    for lag in 13...50 {
      var correlation = 0.0
      for i in lag..<values.count {
        correlation += dot(dynamic[i], dynamic[i - lag])
      }
      peak = max(peak, correlation)
    }
    return [mean, sqrt(variance), energy / n, sqrt(jerk / (n - 1)) * 50,
            peak / (energy + n * 0.0025)]
  }
}
