import { Button } from "@/components/ui/button";
import { HrefLink } from "@/lib/router/HrefLink";

interface LabeledActionButtonProps {
  label: string;
  onClick?: () => void;
  /** Renders a link to this URL instead of a button. */
  href?: string;
  disabled?: boolean;
  children: React.ReactNode; // icon + text
}

export function LabeledActionButton({
  label,
  onClick,
  href,
  disabled,
  children,
}: LabeledActionButtonProps) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-gray-500">{label}</p>
      {href ? (
        <Button variant="outline" asChild>
          <HrefLink href={href}>{children}</HrefLink>
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      )}
    </div>
  );
}
