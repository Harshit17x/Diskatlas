import Photos
import UIKit

/// The photo library. On most iPhones it takes more space than anything else.
enum PhotoLibrary {
  /// The page shows the largest ones, so the small ones only count in the totals.
  private static let listedPerKind = 200

  struct Photo: Encodable {
    let id: String
    let name: String
    let kind: String
    let sizeBytes: Int64
    let createdAt: Int?
    let durationSeconds: Double
    let width: Int
    let height: Int
    let isFavorite: Bool
  }

  struct Total: Encodable {
    var count = 0
    var sizeBytes: Int64 = 0
  }

  struct Library: Encodable {
    /// `full`, `limited` (only photos the person chose) or `denied`.
    let access: String
    var photos: [Photo] = []
    var totals: [String: Total] = [:]
  }

  static func list(done: @escaping (Library) -> Void) {
    PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
      guard status == .authorized || status == .limited else { return done(Library(access: "denied")) }
      DispatchQueue.global(qos: .userInitiated).async {
        done(read(access: status == .limited ? "limited" : "full"))
      }
    }
  }

  private static func read(access: String) -> Library {
    var library = Library(access: access)
    var byKind: [String: [Photo]] = [:]
    PHAsset.fetchAssets(with: nil).enumerateObjects { asset, _, _ in
      // Each photo makes temporary objects, and there can be 100,000 photos.
      autoreleasepool {
        let photo = describe(asset)
        library.totals[photo.kind, default: Total()].count += 1
        library.totals[photo.kind, default: Total()].sizeBytes += photo.sizeBytes
        byKind[photo.kind, default: []].append(photo)
        if byKind[photo.kind]!.count >= listedPerKind * 10 {
          byKind[photo.kind] = largest(byKind[photo.kind]!)
        }
      }
    }
    library.photos = byKind.values.flatMap(largest).sorted { $0.sizeBytes > $1.sizeBytes }
    return library
  }

  private static func largest(_ photos: [Photo]) -> [Photo] {
    Array(photos.sorted { $0.sizeBytes > $1.sizeBytes }.prefix(listedPerKind))
  }

  private static func describe(_ asset: PHAsset) -> Photo {
    // A Live Photo has a picture and a video, and an edited photo keeps its original.
    let resources = PHAssetResource.assetResources(for: asset)
    let kind =
      asset.mediaType == .video ? "video" : asset.mediaSubtypes.contains(.photoScreenshot) ? "screenshot" : "photo"
    return Photo(
      id: asset.localIdentifier,
      name: resources.first?.originalFilename ?? "Photo",
      kind: kind,
      sizeBytes: resources.reduce(0) { $0 + size(of: $1) },
      createdAt: asset.creationDate.map { Int($0.timeIntervalSince1970) },
      durationSeconds: asset.duration,
      width: asset.pixelWidth,
      height: asset.pixelHeight,
      isFavorite: asset.isFavorite)
  }

  /// PhotoKit knows the size but has no public property for it, so check before asking.
  private static func size(of resource: PHAssetResource) -> Int64 {
    guard resource.responds(to: Selector(("fileSize"))) else { return 0 }
    return (resource.value(forKey: "fileSize") as? NSNumber)?.int64Value ?? 0
  }

  static func thumbnail(id: String, pixels: Int, done: @escaping (String?) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
        return done(nil)
      }
      let options = PHImageRequestOptions()
      // Synchronous, so it answers exactly once. Never downloads from iCloud.
      options.isSynchronous = true
      options.isNetworkAccessAllowed = false
      options.resizeMode = .fast
      PHImageManager.default().requestImage(
        for: asset, targetSize: CGSize(width: pixels, height: pixels), contentMode: .aspectFill, options: options
      ) { image, _ in done(image?.jpegBase64) }
    }
  }

  static func delete(ids: [String], done: @escaping (Result<Int, Error>) -> Void) {
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
    let count = assets.count
    PHPhotoLibrary.shared().performChanges {
      PHAssetChangeRequest.deleteAssets(assets)
    } completionHandler: { deleted, error in
      if deleted { return done(.success(count)) }
      // The person chose "Don't Allow" in the question from iOS.
      if let error = error as? PHPhotosError, error.code == .userCancelled { return done(.success(0)) }
      done(.failure(error ?? CocoaError(.featureUnsupported)))
    }
  }
}
