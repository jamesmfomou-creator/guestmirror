import { describe, expect, it } from "vitest";
import { PRO_ACCESS_IP_LIMIT_PER_HOUR, ProAccessRateLimited, proAccessSchema, saveProAccessRequest, type ProAccessStore } from "./proAccess";

function memoryStore() {
  const rows: Record<string, unknown>[] = [];
  let failInsertOnce = false;
  const store: ProAccessStore & { rows: typeof rows; raceNext: () => void } = {
    rows,
    raceNext: () => (failInsertOnce = true),
    async recentRequestsFromIp(ipHash, since) {
      return rows.filter((r) => r.ip_hash === ipHash && String(r.updated_at) >= since).length;
    },
    async findByEmail(email) {
      const r = rows.find((x) => x.email === email);
      return r ? { id: String(r.id), request_count: Number(r.request_count) } : null;
    },
    async insert(row) {
      if (failInsertOnce) {
        failInsertOnce = false;
        rows.push({ ...row, id: `r${rows.length}`, request_count: 1 });
        return "duplicate";
      }
      rows.push({ ...row, id: `r${rows.length}`, request_count: 1 });
      return "ok";
    },
    async update(id, row) {
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, row);
    },
  };
  return store;
}

const input = (email = "Contact@Conciergerie.fr") =>
  proAccessSchema.parse({ email, company: "Brive Conciergerie", propertyCount: "6-20", source: "paywall" });

describe("GuestMirror Pro access requests", () => {
  it("validates the three fields; email normalised; unknown source falls back", () => {
    expect(input().email).toBe("contact@conciergerie.fr");
    expect(proAccessSchema.safeParse({ email: "x", company: "A", propertyCount: "6-20" }).success).toBe(false);
    expect(proAccessSchema.safeParse({ email: "a@b.fr", company: "AB", propertyCount: "1000" }).success).toBe(false);
    expect(proAccessSchema.parse({ email: "a@b.fr", company: "AB", propertyCount: "51+", source: "evil" }).source).toBe("pricing_page");
  });

  it("one row per email: a second request updates it", async () => {
    const store = memoryStore();
    expect(await saveProAccessRequest(input(), "ip1", store)).toBe("created");
    expect(await saveProAccessRequest(input("contact@conciergerie.fr"), "ip1", store)).toBe("updated");
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0].request_count).toBe(2);
  });

  it("two simultaneous requests end in one row", async () => {
    const store = memoryStore();
    store.raceNext();
    expect(await saveProAccessRequest(input(), "ip1", store)).toBe("updated");
    expect(store.rows).toHaveLength(1);
  });

  it("rate limit per client address and hour", async () => {
    const store = memoryStore();
    for (let i = 0; i < PRO_ACCESS_IP_LIMIT_PER_HOUR; i++) await saveProAccessRequest(input(`p${i}@x.fr`), "ipX", store);
    await expect(saveProAccessRequest(input("late@x.fr"), "ipX", store)).rejects.toBeInstanceOf(ProAccessRateLimited);
    // Another address is not affected.
    expect(await saveProAccessRequest(input("other@x.fr"), "ipY", store)).toBe("created");
  });
});
