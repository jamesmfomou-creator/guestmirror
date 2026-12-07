import { describe, expect, it } from "vitest";
import { batchFinishedEmail, summarize } from "./notify";

describe("batch finished email", () => {
  it("counts analysed, successful and failed properties (canceled ones are left out)", () => {
    const s = summarize([
      { name: "A", status: "completed" },
      { name: "B", status: "completed" },
      { name: "C", status: "failed" },
      { name: "D", status: "canceled" },
    ]);
    expect(s).toMatchObject({ total: 3, completed: 2, notCompleted: 1, canceled: 1 });
    const { subject, html } = batchFinishedEmail(s);
    expect(subject).toBe("Tes analyses sont terminées : 2 rapports prêts sur 3");
    expect(html).toContain("3 logements analysés");
    expect(html).toContain("2 réussites</strong>, 1 échec");
    expect(html).toContain("Consulter mes rapports");
    expect(html).toContain("/espace/logements");
    expect(html).not.toContain(">D<");
  });

  it("singular wording and no failure paragraph when everything succeeded", () => {
    const { subject, html } = batchFinishedEmail(summarize([{ name: "Studio", status: "completed" }]));
    expect(subject).toBe("Ton analyse est terminée");
    expect(batchFinishedEmail(summarize([{ name: "A", status: "completed" }, { name: "B", status: "completed" }])).subject).toBe("Tes 2 analyses sont terminées");
    expect(html).not.toContain("n'a pas pu être analysé");
  });

  it("escapes property names (owner-typed text) and carries no access token", () => {
    const { html } = batchFinishedEmail(summarize([{ name: `<img src=x onerror=alert(1)>`, status: "completed" }]));
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
    expect(html).not.toMatch(/token=|code=|session=/);
  });
});
