import { requirePro, json } from "@/lib/b2b/auth";
import { getPortfolio } from "@/lib/b2b/portfolio";

// The whole dashboard state for the verified professional (properties, last
// analyses, recent grouped runs, credits).
export async function GET() {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  try {
    return json(await getPortfolio(auth.ctx.email, auth.ctx.plan));
  } catch (err) {
    console.error("[pro] portfolio failed:", err instanceof Error ? err.message : err);
    return json({ error: "Impossible de charger tes logements pour le moment." }, 500);
  }
}
