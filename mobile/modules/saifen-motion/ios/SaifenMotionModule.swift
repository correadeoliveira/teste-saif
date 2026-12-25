import ExpoModulesCore
import Foundation

public final class SaifenMotionModule: Module {
  // CMSensorDataList must be enumerated on one thread, away from the UI.
  private let worker = DispatchQueue(label: "saifen.motion.history", qos: .utility)

  public func definition() -> ModuleDefinition {
    Name("SaifenMotion")
    AsyncFunction("status") { MotionRecorder.status() }
    AsyncFunction("record") { MotionRecorder.record() }.runOnQueue(worker)
    AsyncFunction("read") { (fromMs: Double, toMs: Double) in
      MotionRecorder.read(fromMs: fromMs, toMs: toMs)
    }.runOnQueue(worker)
  }
}
