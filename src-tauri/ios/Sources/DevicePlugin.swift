import QuickLook
import QuickLookThumbnailing
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

/// What only iOS's own interface can tell or do. The other half is `services/device.rs`.
///
/// Tauri calls these one after another on a background queue, so slow work goes to another one.
class DevicePlugin: Plugin {
  private let folders = Folders()
  /// Finishes the open question, for example with the folder the person picked.
  private var picked: ((URL?) -> Void)?
  private var shownFile: URL?

  // MARK: Storage

  @objc func volumes(_ invoke: Invoke) {
    let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let own = Volume(id: "documents", name: "DiskAtlas folder", url: documents, isPrimary: true)
    let others = folders.all().map { Volume(id: $0.id, name: $0.name, url: $0.url, isPrimary: false) }
    invoke.resolve(["volumes": [own] + others])
  }

  /// iOS shows an app only its own files, and the folders the person picks here.
  @objc func addFolder(_ invoke: Invoke) {
    DispatchQueue.main.async {
      guard self.picked == nil, let top = self.topController() else {
        return invoke.reject("Another window is open")
      }
      self.picked = { url in
        self.picked = nil
        guard let url = url else { return invoke.resolve(["id": String?.none]) }
        do {
          invoke.resolve(["id": try self.folders.add(url)])
        } catch {
          invoke.reject("iOS did not let DiskAtlas keep this folder: \(error.localizedDescription)")
        }
      }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
      picker.delegate = self
      picker.presentationController?.delegate = self
      top.present(picker, animated: true)
    }
  }

  /// Forgets a folder. Its files stay.
  @objc func removeFolder(_ invoke: Invoke) throws {
    folders.remove(try invoke.parseArgs(IdArgs.self).id)
    invoke.resolve()
  }

  // MARK: Files

  @objc func openFolder(_ invoke: Invoke) throws {
    let path = try invoke.parseArgs(PathArgs.self).path
    var address = URLComponents()
    address.scheme = "shareddocuments"
    address.path = path
    address.host = ""
    open(address.url, for: invoke, failure: "The Files app cannot show this folder")
  }

  @objc func openFile(_ invoke: Invoke) throws {
    let url = URL(fileURLWithPath: try invoke.parseArgs(PathArgs.self).path)
    DispatchQueue.main.async {
      guard let top = self.topController() else { return invoke.reject("Another window is open") }
      self.shownFile = url
      let viewer = QLPreviewController()
      viewer.dataSource = self
      top.present(viewer, animated: true) { invoke.resolve() }
    }
  }

  @objc func thumbnail(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ThumbnailArgs.self)
    let request = QLThumbnailGenerator.Request(
      fileAt: URL(fileURLWithPath: args.path),
      size: CGSize(width: args.pixels, height: args.pixels),
      scale: 1,
      representationTypes: .thumbnail)
    QLThumbnailGenerator.shared.generateBestRepresentation(for: request) { picture, _ in
      invoke.resolve(["jpeg": picture?.uiImage.jpegBase64])
    }
  }

  // MARK: Photos

  @objc func photos(_ invoke: Invoke) {
    PhotoLibrary.list { invoke.resolve($0) }
  }

  @objc func photoThumbnail(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PhotoArgs.self)
    PhotoLibrary.thumbnail(id: args.id, pixels: args.pixels) { invoke.resolve(["jpeg": $0]) }
  }

  /// iOS asks the person first, and keeps the photos in Recently Deleted for 30 days.
  @objc func deletePhotos(_ invoke: Invoke) throws {
    PhotoLibrary.delete(ids: try invoke.parseArgs(IdsArgs.self).ids) { result in
      switch result {
      case .success(let deleted): invoke.resolve(["deleted": deleted])
      case .failure(let error): invoke.reject(error.localizedDescription)
      }
    }
  }

  // MARK: App

  /// The page in Settings where the person can change what DiskAtlas may see.
  @objc func openFileAccessSettings(_ invoke: Invoke) {
    open(URL(string: UIApplication.openSettingsURLString), for: invoke, failure: "Settings could not be opened")
  }

  @objc func keepScreenOn(_ invoke: Invoke) throws {
    let on = try invoke.parseArgs(SwitchArgs.self).on
    DispatchQueue.main.async {
      UIApplication.shared.isIdleTimerDisabled = on
      invoke.resolve()
    }
  }

  /// Makes the clock and iOS's own windows match the page.
  @objc func darkBars(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SwitchArgs.self)
    DispatchQueue.main.async {
      let style: UIUserInterfaceStyle = args.automatic == true ? .unspecified : args.on ? .dark : .light
      self.manager.viewController?.view.window?.overrideUserInterfaceStyle = style
      invoke.resolve()
    }
  }

  // MARK: Helpers

  private func open(_ url: URL?, for invoke: Invoke, failure: String) {
    DispatchQueue.main.async {
      guard let url = url else { return invoke.reject(failure) }
      UIApplication.shared.open(url) { $0 ? invoke.resolve() : invoke.reject(failure) }
    }
  }

  private func topController() -> UIViewController? {
    var top = manager.viewController
    while let next = top?.presentedViewController { top = next }
    return top
  }
}

extension DevicePlugin: UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    picked?(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    picked?(nil)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    picked?(nil)
  }
}

extension DevicePlugin: QLPreviewControllerDataSource {
  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { shownFile == nil ? 0 : 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    (shownFile ?? URL(fileURLWithPath: "/")) as NSURL
  }
}

private struct PathArgs: Decodable { let path: String }
private struct IdArgs: Decodable { let id: String }
private struct IdsArgs: Decodable { let ids: [String] }
private struct ThumbnailArgs: Decodable { let path: String; let pixels: Int }
private struct PhotoArgs: Decodable { let id: String; let pixels: Int }
private struct SwitchArgs: Decodable { let on: Bool; let automatic: Bool? }

extension UIImage {
  var jpegBase64: String? { jpegData(compressionQuality: 0.8)?.base64EncodedString() }
}

@_cdecl("init_plugin_device")
func initPlugin() -> Plugin { DevicePlugin() }
