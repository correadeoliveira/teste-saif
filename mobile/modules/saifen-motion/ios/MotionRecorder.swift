import CoreMotion
import Foundation

enum MotionRecorder {
  static func status() -> String {
    guard CMSensorRecorder.isAccelerometerRecordingAvailable() else { return "unavailable" }
    switch CMSensorRecorder.authorizationStatus() {
    case .authorized: return "authorized"
    case .notDetermined: return "undetermined"
    default: return "denied"
    }
  }

  static func record() -> Bool {
    guard status() == "authorized" else { return false }
    CMSensorRecorder().recordAccelerometer(forDuration: 43_200)
    return true
  }

  static func read(fromMs: Double, toMs: Double) -> [[Double]]? {
    guard fromMs.isFinite, toMs.isFinite, fromMs < toMs, toMs - fromMs <= 900_000,
          status() == "authorized" else { return nil }
    let from = Date(timeIntervalSince1970: fromMs / 1000)
    let to = Date(timeIntervalSince1970: toMs / 1000)
    guard let list = CMSensorRecorder().accelerometerData(from: from, to: to) else { return nil }
    var windows = MotionWindows()
    var iterator = NSFastEnumerationIterator(list)
    while let sample = iterator.next() as? CMRecordedAccelerometerData {
      guard sample.startDate > from, sample.startDate <= to else { continue }
      let a = sample.acceleration
      windows.append(time: sample.timestamp, x: a.x, y: a.y, z: a.z)
    }
    return windows.features
  }
}
