import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import * as store from "@/lib/b2b/store";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return json({ error: "Analyse groupée introuvable." }, 404);
  const batch = await store.getBatch(id, auth.ctx.email);
  return batch ? json({ batch }) : json({ error: "Analyse groupée introuvable." }, 404);
}
