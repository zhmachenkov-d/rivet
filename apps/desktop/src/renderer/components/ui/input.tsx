import * as React from "react";
import { cn } from "../../lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "flex-1 rounded-md border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] px-2.5 py-2 font-mono text-xs text-[var(--color-on-surface)]",
        className,
      )}
      {...props}
    />
  );
}
