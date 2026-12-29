import Foundation

/// The folders the person let DiskAtlas see. iOS gives a bookmark for each, which keeps working
/// after a restart.
final class Folders {
  struct Folder {
    let id: String
    let name: String
    let url: URL
  }

  private struct Saved: Codable {
    let id: String
    var name: String
    var bookmark: Data
  }

  private let key = "folders"
  private let lock = NSLock()
  /// Folders in use. iOS closes them when the app ends.
  private var open: [String: URL] = [:]

  func all() -> [Folder] {
    lock.lock()
    defer { lock.unlock() }
    var saved = load()
    var changed = false
    let found = saved.indices.compactMap { index -> Folder? in
      let item = saved[index]
      if let url = open[item.id] { return Folder(id: item.id, name: item.name, url: url) }
      var isStale = false
      // Fails while a USB drive is not plugged in, so the folder is skipped but not forgotten.
      guard let url = try? URL(resolvingBookmarkData: item.bookmark, bookmarkDataIsStale: &isStale),
        url.startAccessingSecurityScopedResource()
      else { return nil }
      if isStale, let bookmark = try? url.bookmarkData() {
        saved[index].bookmark = bookmark
        changed = true
      }
      open[item.id] = url
      return Folder(id: item.id, name: item.name, url: url)
    }
    if changed { save(saved) }
    return found
  }

  /// Returns the id of the folder, which is the old one when it was added before.
  func add(_ url: URL) throws -> String {
    if let known = all().first(where: { $0.url.path == url.path }) { return known.id }
    lock.lock()
    defer { lock.unlock() }
    guard url.startAccessingSecurityScopedResource() else { throw CocoaError(.fileReadNoPermission) }
    do {
      let item = Saved(id: UUID().uuidString, name: url.lastPathComponent, bookmark: try url.bookmarkData())
      save(load() + [item])
      open[item.id] = url
      return item.id
    } catch {
      url.stopAccessingSecurityScopedResource()
      throw error
    }
  }

  func remove(_ id: String) {
    lock.lock()
    defer { lock.unlock() }
    save(load().filter { $0.id != id })
    open.removeValue(forKey: id)?.stopAccessingSecurityScopedResource()
  }

  private func load() -> [Saved] {
    UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([Saved].self, from: $0) } ?? []
  }

  private func save(_ items: [Saved]) {
    UserDefaults.standard.set(try? JSONEncoder().encode(items), forKey: key)
  }
}

/// A place DiskAtlas can scan.
struct Volume: Encodable {
  let id: String
  let name: String
  let path: String
  let isPrimary: Bool
  let isRemovable: Bool
  let isReadOnly: Bool
  let totalBytes: Int64
  let freeBytes: Int64

  init(id: String, name: String, url: URL, isPrimary: Bool) {
    let values = try? url.resourceValues(forKeys: [
      .volumeTotalCapacityKey, .volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey,
      .volumeIsInternalKey,
    ])
    // Counts what iOS clears by itself when space runs out, like the Settings app does. Drives
    // other than the phone answer 0.
    let important = values?.volumeAvailableCapacityForImportantUsage ?? 0
    self.id = id
    self.name = name
    self.path = url.path
    self.isPrimary = isPrimary
    isRemovable = values?.volumeIsInternal == false
    isReadOnly = !FileManager.default.isWritableFile(atPath: url.path)
    totalBytes = Int64(values?.volumeTotalCapacity ?? 0)
    freeBytes = important > 0 ? important : Int64(values?.volumeAvailableCapacity ?? 0)
  }
}
