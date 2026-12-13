import { z } from "zod";

// The editor persists Markdown. Only allow plain headings, never inline
// markup, imported files, or links from a deployment's configuration.
const heading = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}\p{Zs}.,:;()/&+%'’–—-]*$/u)
  .refine((value) => !/care-report-image:/i.test(value));

const sections = z
  .array(heading)
  .min(1)
  .max(12)
  .refine(
    (items) =>
      new Set(items.map((item) => item.normalize().toLowerCase())).size ===
      items.length,
  );

export const reportTemplatesSchema = z
  .array(
    z.object({
      title: z.string().trim().min(1).max(80),
      sections,
    }),
  )
  .max(20)
  .refine(
    (items) => new Set(items.map(({ title }) => title)).size === items.length,
  );

export function reportSectionMarkdown(lines: string): string | undefined {
  const parsed = sections.safeParse(
    lines.split(/\r?\n/).filter((line) => line.trim()),
  );
  if (!parsed.success) return;
  return parsed.data.map((label) => "## " + label).join("\n\n");
}
