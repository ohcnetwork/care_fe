import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

function ExpandableText({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center", className)}
      data-slot="expandable-text-root"
      {...props}
    >
      {children}
    </div>
  );
}

// Write, measure, then restore as a group. Alternating style writes and
// reads per description forces the whole table to lay out for every row.
function checkOverflow(contents: HTMLDivElement[]) {
  const clamps = contents.map((content) => {
    const clamp = content.style.getPropertyValue("-webkit-line-clamp");
    content.style.setProperty("-webkit-line-clamp", "unset");
    content.style.setProperty("height", "calc(var(--spacing) * 6)");
    return clamp;
  });

  const overflow = contents.map(
    (content) => content.scrollHeight > content.offsetHeight,
  );

  contents.forEach((content, index) => {
    content.style.setProperty("-webkit-line-clamp", clamps[index]);
    content.style.setProperty("height", "auto");
    content.dataset.overflow = String(overflow[index]);
  });
}

const pending = new Set<HTMLDivElement>();
let overflowObserver: ResizeObserver | undefined;

function observeOverflow(content: HTMLDivElement) {
  overflowObserver ??= new ResizeObserver((entries) => {
    checkOverflow(entries.map(({ target }) => target as HTMLDivElement));
  });

  // Establish initial button visibility before ResizeObserver starts
  // delivering changes, since the button can change the available width.
  if (!pending.size) {
    queueMicrotask(() => {
      checkOverflow([...pending]);
      pending.clear();
    });
  }
  pending.add(content);
  overflowObserver.observe(content);

  return () => {
    pending.delete(content);
    overflowObserver?.unobserve(content);
  };
}

function ExpandableTextContent({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    if (content) return observeOverflow(content);
  }, []);

  return (
    <div
      ref={contentRef}
      className={cn(
        "peer line-clamp-1 data-[expanded=true]:line-clamp-none",
        className,
      )}
      data-slot="expandable-text-content"
      {...props}
    >
      {children}
    </div>
  );
}

function ExpandableTextExpandButton({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  const buttonRef = useRef<HTMLButtonElement>(null);

  const handleClick = () => {
    const contentElement = buttonRef.current
      ?.closest("[data-slot='expandable-text-root']")
      ?.querySelector("[data-slot='expandable-text-content']");
    if (contentElement) {
      contentElement.setAttribute("data-expanded", "true");
      buttonRef.current?.remove();
    }
  };

  return (
    <Button
      ref={buttonRef}
      variant="secondary"
      size="xs"
      onClick={handleClick}
      className={cn("hidden peer-data-[overflow=true]:inline-flex", className)}
      data-slot="expandable-text-expand-button"
      {...props}
    >
      {children}
    </Button>
  );
}

export { ExpandableText, ExpandableTextContent, ExpandableTextExpandButton };
