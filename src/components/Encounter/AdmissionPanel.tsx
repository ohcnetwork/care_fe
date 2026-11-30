import { useId } from "react";

import { cn } from "@/lib/utils";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  title: string;
  /** 1 when the card's title is the page's title. */
  headingLevel?: 1 | 2;
  className?: string;
  children: React.ReactNode;
}

/** A section of the admission page: a CareUI card named by its title. */
export function AdmissionPanel({
  title,
  headingLevel = 2,
  className,
  children,
}: Props) {
  const titleId = useId();
  return (
    <Card
      role="region"
      aria-labelledby={titleId}
      className={cn("w-full min-w-0", className)}
    >
      <CardHeader className="p-4 pb-3 md:px-6 md:pt-5">
        <CardTitle
          id={titleId}
          role="heading"
          aria-level={headingLevel}
          className="[overflow-wrap:anywhere]"
        >
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container/admission-panel space-y-3 px-4 pb-4 md:px-6 md:pb-6">
        {children}
      </CardContent>
    </Card>
  );
}
