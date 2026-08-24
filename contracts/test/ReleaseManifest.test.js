const { expect } = require("chai");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildReleaseManifest, writeImmutableManifest, verifyReleaseManifest, releaseDigest } = require("../scripts/lib/releaseManifest");

describe("M3 immutable deployment manifest", function () {
  it("hashes chain, bytecode, ABI and deployment provenance into the release ID", async function () {
    const provider = { getCode: async (address) => address.endsWith("1") ? "0x6001" : "0x6002" };
    const manifest = await buildReleaseManifest({
      network: "fuji", chainId: 43113, deployer: "0x0000000000000000000000000000000000000009", provider,
      contracts: {
        TicketRight: { address: "0x0000000000000000000000000000000000000001", abi: ["a"], deploymentBlock: 10, deploymentTxHash: "0xaa" },
        TicketRegistry: { address: "0x0000000000000000000000000000000000000002", abi: ["b"], deploymentBlock: 11, deploymentTxHash: "0xbb" },
      },
      roles: { relayer: "0x0000000000000000000000000000000000000009" },
      createdAt: "2026-08-25T00:00:00.000Z",
    });
    expect(manifest.releaseId).to.match(/^[0-9a-f]{64}$/);
    expect(manifest.contracts.TicketRight.runtimeCodeHash).to.match(/^0x[0-9a-f]{64}$/);
    expect(manifest.contracts.TicketRight.abiHash).to.match(/^0x[0-9a-f]{64}$/);
    expect(verifyReleaseManifest(manifest)).to.equal(true);
    const changed = structuredClone(manifest);
    changed.contracts.TicketRight.address = "0x0000000000000000000000000000000000000003";
    expect(() => verifyReleaseManifest(changed)).to.throw("release ID");
  });

  it("refuses to overwrite a published release manifest", function () {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vietticket-release-"));
    const target = path.join(directory, "fuji-release.json");
    const manifest = { schemaVersion: 1 };
    manifest.releaseId = releaseDigest(manifest);
    writeImmutableManifest(target, manifest);
    expect(() => writeImmutableManifest(target, manifest)).to.throw("already exists");
    fs.rmSync(directory, { recursive: true, force: true });
  });
});
