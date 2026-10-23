import { z } from "zod";

export const trackSchema = z.object({
  reference: z.string().trim().min(4).max(20),
  email: z.string().trim().email().max(254),
}).strict();
