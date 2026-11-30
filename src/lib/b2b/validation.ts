import { z } from "zod";
import { PLATFORM_IDS } from "@/lib/platforms";
import { B2B_LIMITS } from "./quota";

// Request bodies of /api/pro/*. Shared limits with the B2C upload: images
// are compressed in the browser (lib/files.ts) and sent one per request, so
// a body stays far below the hosting limit.

const optText = (max: number) => z.string().trim().max(max).nullable().optional();

export const addLinkSchema = z.object({
  kind: z.literal("link"),
  url: z.string().trim().min(8).max(500),
  name: optText(120),
});

export const addManualSchema = z.object({
  kind: z.literal("manual"),
  name: z.string().trim().min(1).max(120),
  platform: z.enum(PLATFORM_IDS),
  url: optText(500),
  title: optText(300),
  description: optText(8000),
  city: optText(120),
  propertyType: optText(80),
  guestCapacity: optText(20),
  nightlyPrice: optText(20),
});

export const addPropertySchema = z.discriminatedUnion("kind", [addLinkSchema, addManualSchema]);

export const updatePropertySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    platform: z.enum(PLATFORM_IDS).optional(),
    title: optText(300),
    description: optText(8000),
    city: optText(120),
    propertyType: optText(80),
    guestCapacity: optText(20),
    nightlyPrice: optText(20),
  })
  .strict();

/** One compressed photo (~320 KB in practice); 3 MB of base64 at most. */
export const imageSchema = z.object({
  base64: z.string().min(10).max(3_000_000),
  mediaType: z.string().regex(/^image\/(png|jpeg|jpg|webp)$/),
});

export const createBatchSchema = z.object({
  propertyIds: z.array(z.string().uuid()).min(1).max(B2B_LIMITS.maxBatchSize),
});

/** Uploaded photos per property. */
export const MAX_PROPERTY_IMAGES = 10;
