// React 19 renders the HTML popover attributes, but the installed @types/react (18.x)
// doesn't declare them yet.
import "react";

declare module "react" {
  interface HTMLAttributes<T> {
    popover?: "" | "auto" | "manual";
  }
  interface ButtonHTMLAttributes<T> {
    popoverTarget?: string;
    popoverTargetAction?: "toggle" | "show" | "hide";
  }
}
