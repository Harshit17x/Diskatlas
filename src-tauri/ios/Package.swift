// swift-tools-version:5.5
import PackageDescription

// The Swift half of `services/device.rs`. `build.rs` puts Tauri's own package in `.tauri`.
let package = Package(
  name: "diskatlas-device",
  platforms: [.iOS(.v15)],
  products: [.library(name: "diskatlas-device", type: .static, targets: ["diskatlas-device"])],
  dependencies: [.package(name: "Tauri", path: ".tauri/tauri-api")],
  targets: [.target(name: "diskatlas-device", dependencies: [.byName(name: "Tauri")], path: "Sources")]
)
