class Swiftguard < Formula
  desc "Check SwiftPM checksums and inspect local XCFramework ZIPs"
  homepage "https://github.com/saidi19/swiftguard"
  url "https://github.com/saidi19/swiftguard/releases/download/v0.4.1/saidi19-swiftguard-0.4.1.tgz"
  sha256 "363babd752ec4048b9171f28ed22036e4eeae977f17e5e2e70740397c98bc677"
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
