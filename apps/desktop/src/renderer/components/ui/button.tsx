import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default: "bg-[var(--color-primary)] text-[var(--color-on-primary)]",
        outline:
          "border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] text-[var(--color-on-surface)]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Button({
  className,
  variant,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button className={cn(buttonVariants({ variant }), className)} {...props} />;
}
