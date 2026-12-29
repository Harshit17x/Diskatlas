import XCTest

/// Uses the installed app the way a person does. `run.sh` prepares the simulator.
final class AppTests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "com.diskatlas.app")

  override func setUp() {
    continueAfterFailure = false
    app.launch()
  }

  override func tearDown() { shoot("last screen") }

  func test1ScanPreviewAndDelete() {
    see("Choose what DiskAtlas may see", within: 60)
    sleep(2)
    shoot("home")

    tap("Scan")
    tap("Start Scan")
    see("Scan complete", within: 60)
    shoot("scan complete")
    tap("See files")
    see("trip.mp4")
    shoot("files")

    tap("Preview", containing: "notes.txt")
    see("milk and coffee")
    shoot("preview")
    tap("Delete…")
    tap("I do not need", containing: "this file")
    tap("Move items")
    see("Moved notes.txt to the Trash.")

    open("Clean up")
    // The name of the tab ends with the number of items.
    tap("Trash", containing: "1")
    see("notes.txt")
    shoot("trash")
  }

  func test2DeleteAPhoto() {
    open("Photos")
    answer("Allow Full Access")
    // A name and a size, such as "IMG_0001.HEIC, 2.8 MB". iOS counts these as switches, not buttons.
    let first = app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label MATCHES %@", ".+, [0-9.]+ [KM]B")).firstMatch
    XCTAssertTrue(first.waitForExistence(timeout: 30), "no photos are listed")
    sleep(2)
    shoot("photos")
    first.tap()
    tap("Delete…")
    answer("Delete")
    see("Moved 1 item to Recently Deleted", within: 60)
    shoot("photo deleted")
  }

  func test3AddAFolder() {
    see("Choose what DiskAtlas may see", within: 60)
    tap("Add a folder")
    let open = app.buttons["Open"]
    XCTAssertTrue(open.waitForExistence(timeout: 20), "the folder picker did not open")
    sleep(3)
    shoot("folder picker")
    let browse = app.buttons["Browse"].firstMatch
    if browse.waitForExistence(timeout: 5) { browse.tap() }
    // The picker may already be inside one of these.
    for name in ["On My iPhone", "DiskAtlas", "Projects"] {
      let place = app.cells.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
      if place.waitForExistence(timeout: 8) { place.tap() }
      sleep(1)
      shoot("picker \(name)")
    }
    XCTAssertTrue(open.isEnabled, "no folder is chosen")
    open.tap()
    see("Start Scan", within: 20)
    shoot("scan the folder")
    tap("Start Scan")
    see("Scan complete", within: 60)
  }

  // MARK: Helpers

  /// Answers a question from iOS itself, which may belong to the app or to the system.
  private func answer(_ button: String) {
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    // iOS starts a helper for some questions, which can take a minute on a slow computer.
    let end = Date().addingTimeInterval(150)
    while Date() < end {
      // The question about photos is drawn by a helper and may not count as an alert.
      for choices in [system.alerts.buttons, app.alerts.buttons, system.buttons] {
        let choice = choices[button].firstMatch
        guard choice.exists else { continue }
        shoot("iOS asks \(button)")
        choice.tap()
        return
      }
      sleep(1)
    }
    XCTFail("iOS did not ask '\(button)'")
  }

  private func element(_ text: String, containing more: String) -> XCUIElement {
    app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", text, more)).firstMatch
  }

  private func see(_ text: String, within seconds: TimeInterval = 15) {
    let found = app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", text, text)).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: seconds), "'\(text)' is not on the screen")
  }

  /// A button with this name. With `more` anything whose name starts so and has `more` in it.
  private func tap(_ text: String, containing more: String? = nil) {
    let target = more.map { element(text, containing: $0) } ?? app.webViews.buttons[text].firstMatch
    XCTAssertTrue(target.waitForExistence(timeout: 15), "there is no '\(text)' to tap")
    target.tap()
  }

  /// A tab at the bottom of the screen.
  private func open(_ tab: String) {
    let button = app.webViews.buttons.matching(identifier: tab).allElementsBoundByIndex.last
    XCTAssertTrue(app.webViews.buttons[tab].firstMatch.waitForExistence(timeout: 30), "there is no '\(tab)' tab")
    (button ?? app.webViews.buttons[tab].firstMatch).tap()
  }

  private func shoot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = name
    picture.lifetime = .keepAlways
    add(picture)
  }
}
