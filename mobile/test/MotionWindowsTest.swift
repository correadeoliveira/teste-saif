import Foundation

@main
struct MotionWindowsTest {
  static func main() throws {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    let samples = try JSONDecoder().decode([[Double]].self, from: input)
    var windows = MotionWindows()
    for s in samples {
      windows.append(time: s[0], x: s[1], y: s[2], z: s[3])
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(windows.features))
  }
}
