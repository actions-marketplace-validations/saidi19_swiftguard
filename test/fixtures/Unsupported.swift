// A deliberately unsupported host. The checker must never try to download it.
import PackageDescription

let target = Target.binaryTarget(
    name: "Demo",
    url: "https://example.org/Demo.zip",
    checksum: "0000000000000000000000000000000000000000000000000000000000000000"
)
