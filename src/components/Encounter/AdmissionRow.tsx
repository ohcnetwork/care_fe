import { useId } from "react";

import { EyebrowTitle } from "@/components/ui/typography";

interface Props {
  title: string;
  /** Below the card title: 2 under the page's title, 3 under a section's. */
  headingLevel?: 2 | 3;
  children: React.ReactNode;
}

/**
 * One question of the admission form: its title beside the answer when the
 * card is wide, above it when narrow. Answers grow downward, so a long list
 * (departments, care team) doesn't stretch the other questions.
 *
 * Sits in an AdmissionPanel, whose content is the `@container` that sets
 * when the title moves aside.
 */
export function AdmissionRow({ title, headingLevel = 2, children }: Props) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="grid min-w-0 gap-x-6 gap-y-2 py-4 first:pt-0 last:pb-0 @2xl:grid-cols-[11rem_minmax(0,1fr)]"
    >
      <EyebrowTitle
        id={titleId}
        // An h6 in style, at its real place in the outline.
        aria-level={headingLevel}
        className="[overflow-wrap:anywhere] @2xl:pt-2.5"
      >
        {title}
      </EyebrowTitle>
      <div className="@container min-w-0 space-y-3">{children}</div>
    </section>
  );
}
