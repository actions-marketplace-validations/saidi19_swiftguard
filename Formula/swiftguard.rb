class Swiftguard < Formula
  desc "Check SwiftPM checksums and inspect local XCFramework ZIPs"
  homepage "https://github.com/saidi19/swiftguard"
  url "https://github.com/saidi19/swiftguard/releases/download/v0.6.0/saidi19-swiftguard-0.6.0.tgz"
  sha256 "d859d37065ffb45068f819b4e38066e70467d98cbbf4a049a5f72a2f6f5d8e4f"
  license "MIT"

  depends_on "node"
  depends_on "python@3.14"

  def install
    libexec.install "bin", "src", "package.json"
    (libexec/"bin/swiftguard.mjs").chmod 0755
    (bin/"swiftguard").write_env_script libexec/"bin/swiftguard.mjs",
      PATH: "#{Formula["node"].opt_bin}:#{Formula["python@3.14"].opt_bin}:$PATH"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/swiftguard --version").strip
    (testpath/"Package.swift").write <<~SWIFT
      .binaryTarget(name: "Kit", url: "https://example.org/Kit.zip", checksum: "#{"0" * 64}")
    SWIFT
    (testpath/"Kit.zip").write "invalid archive"
    output = shell_output("#{bin}/swiftguard --target Kit --archive Kit.zip --json", 3)
    assert_match "INVALID", output
  end
end
