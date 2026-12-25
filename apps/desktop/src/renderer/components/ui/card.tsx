import * as React from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--color-outline-variant)] bg-[var(--color-surface-bright)] p-4",
        className,
      )}
      {...props}
    />
  );
}
