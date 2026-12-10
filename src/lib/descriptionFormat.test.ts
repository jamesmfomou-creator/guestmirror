import { describe, expect, it } from "vitest";
import { formatListingDescription } from "./descriptionFormat";

const words = (s: string) =>
  s
    .replace(/[*#•]/g, " ")
    .split(/\s+/)
    .filter((w) => w && w !== "-" && w !== "–")
    .join(" ");

describe("formatListingDescription", () => {
  it("splits a wall of text into short paragraphs, without changing a word", () => {
    const text =
      "Mon appartement se trouve en plein cœur de Paris, dans une rue piétonne vivante, à 10 minutes à pied du Louvre. Le salon est lumineux grâce à ses deux grandes fenêtres. La chambre et la cuisine sont entièrement équipées. Vous trouverez une boulangerie juste au pied de l'immeuble. Cet appartement convient aux couples et aux familles.";
    const out = formatListingDescription(text);
    expect(out.split("\n\n").length).toBeGreaterThanOrEqual(2);
    expect(words(out)).toBe(words(text));
  });

  it("puts inline section labels on their own paragraph", () => {
    const text = "Studio lumineux de 16 m². SALON : canapé convertible, table basse. CUISINE : plaque, micro-ondes. MEZZANINE : lit double.";
    const out = formatListingDescription(text);
    expect(out).toBe("Studio lumineux de 16 m².\n\nSALON : canapé convertible, table basse.\n\nCUISINE : plaque, micro-ondes.\n\nMEZZANINE : lit double.");
  });

  it("plain text for Airbnb: Markdown unwrapped, list items as bullets, no blank-line runs", () => {
    const text = "## Le logement\n**Calme** et lumineux.\n\n\n\n- Wifi\n* Parking\n• Lave-linge\n\nÀ bientôt !";
    const out = formatListingDescription(text);
    expect(out).toBe("Le logement\n\nCalme et lumineux.\n\n• Wifi\n• Parking\n• Lave-linge\n\nÀ bientôt !");
    expect(out).not.toMatch(/\n{3,}|\*\*|##/);
  });

  it("is stable: formatting twice changes nothing, a well-laid-out text is kept", () => {
    const good = "Quartier Opéra, à deux pas du métro.\n\nAppartement de 117m² au 2ème étage avec ascenseur.\n\n3 chambres, chacune avec sa salle d'eau.";
    expect(formatListingDescription(good)).toBe(good);
    const once = formatListingDescription("Phrase un est là. Phrase deux est là aussi. Phrase trois. ".repeat(6));
    expect(formatListingDescription(once)).toBe(once);
  });
});
