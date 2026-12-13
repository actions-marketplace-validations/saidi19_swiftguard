// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "Consumer",
    platforms: [.macOS(.v13)],
    dependencies: [
        // Simperium v1.9.2. Review the package and update the manifest pin in verify.sh together.
        .package(url: "https://github.com/Simperium/simperium-ios.git",
                 revision: "50a3a39811f3cbcbece755eee259fa72bc424e95")
    ],
    targets: [
        .executableTarget(name: "Consumer", dependencies: [
            .product(name: "Simperium", package: "simperium-ios")
        ])
    ]
)
