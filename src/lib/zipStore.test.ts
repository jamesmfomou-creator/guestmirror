import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, makeZip } from "./zipStore";

describe("makeZip", () => {
  it("crc32 matches the reference value", () => expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926));

  it("writes an archive that unzip reads back byte for byte, UTF-8 names included", () => {
    const a = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3, 0xff, 0xd9]);
    const b = Buffer.from("Photos retouchées, ordre recommandé.\n", "utf8");
    const zip = makeZip([
      { name: "01-couverture-photo-3.jpg", data: a },
      { name: "LISEZ-MOI.txt", data: b },
    ]);
    const dir = mkdtempSync(join(tmpdir(), "gmzip-"));
    writeFileSync(join(dir, "t.zip"), zip);
    execFileSync("unzip", ["-q", "t.zip"], { cwd: dir });
    expect(readFileSync(join(dir, "01-couverture-photo-3.jpg")).equals(a)).toBe(true);
    expect(readFileSync(join(dir, "LISEZ-MOI.txt"), "utf8")).toBe(b.toString("utf8"));
    const list = execFileSync("unzip", ["-l", "t.zip"], { cwd: dir }).toString();
    expect(list).toContain("2 files");
  });
});
