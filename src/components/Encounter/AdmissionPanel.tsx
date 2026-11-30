import { cn } from "@/lib/utils";

interface Props {
  title: string;
  className?: string;
  children: React.ReactNode;
}

/** A section of the admission page, styled like the encounter summary panels. */
export function AdmissionPanel({ title, className, children }: Props) {
  return (
    <section
      aria-label={title}
      className={cn(
        "min-w-0 w-full rounded-xl border border-gray-200 bg-white",
        className,
      )}
    >
      <div className="flex min-h-11 items-center border-b border-gray-200 px-3 py-1">
        <h2 className="min-w-0 [overflow-wrap:anywhere] text-sm font-bold uppercase tracking-wide text-gray-600">
          {title}
        </h2>
      </div>
      <div className="space-y-3 p-3">{children}</div>
    </section>
  );
}
