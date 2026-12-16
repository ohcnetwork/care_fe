import { cn } from "@/lib/utils";

/**
 * The app's icon, enlarged and blurred into a wash of its colours. Gives each
 * app a backdrop of its own without extra artwork. Place it in an `isolate`
 * container: it sits behind the container's content.
 */
export function AppBackdrop({
  src,
  className,
}: {
  src?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-primary-50/60 dark:bg-primary-950/30",
        className,
      )}
    >
      {src && (
        <img
          src={src}
          alt=""
          className="absolute -top-1/2 left-1/2 size-[140%] max-w-none -translate-x-1/2 object-cover opacity-50 blur-3xl saturate-200 dark:opacity-15 dark:brightness-75"
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      )}
      <div className="absolute inset-0 bg-linear-to-b from-transparent via-card/40 to-card" />
    </div>
  );
}
