import { Children, isValidElement, type ComponentProps, type ReactNode } from "react";
import { Button as AstryxButton } from "@astryxdesign/core/Button";
import { cn } from "@/lib/utils";

type Variant = "default" | "outline" | "secondary" | "ghost" | "destructive";
type Size = "default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

const variants = {
  default: "primary",
  outline: "secondary",
  secondary: "secondary",
  ghost: "ghost",
  destructive: "destructive",
} as const;

function textContent(children: ReactNode): string {
  return Children.toArray(children).map((child) => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    if (isValidElement<{ children?: ReactNode }>(child)) return textContent(child.props.children);
    return "";
  }).join(" ").trim();
}

type SharedButtonProps = {
  variant?: Variant;
  size?: Size;
  className?: string;
  children?: ReactNode;
  "aria-label"?: string;
};

function Button({
  children, className, variant = "default", size = "default", disabled,
  "aria-label": ariaLabel, title, type = "button", icon, endContent, ...props
}: Omit<ComponentProps<"button">, keyof SharedButtonProps | "value"> & SharedButtonProps & {
  icon?: ReactNode;
  endContent?: ReactNode;
}) {
  const iconOnly = size.startsWith("icon");
  return (
    <AstryxButton
      {...props}
      type={type}
      label={ariaLabel ?? (textContent(children) || title || "")}
      tooltip={title && title !== ariaLabel ? title : undefined}
      variant={variants[variant]}
      size={size === "lg" || size === "icon-lg" ? "lg" : size === "default" || size === "icon" ? "md" : "sm"}
      className={cn(!iconOnly && "shrink-0", variant === "default" && "bg-brand text-brand-foreground hover:brightness-95", className)}
      isDisabled={disabled}
      isIconOnly={iconOnly}
      icon={iconOnly ? children : icon}
      endContent={endContent}
    >
      {iconOnly ? undefined : children}
    </AstryxButton>
  );
}

function ButtonLink({
  href, children, className, variant = "default", size = "default", target, rel,
}: SharedButtonProps & { href: string; target?: string; rel?: string }) {
  return (
    <AstryxButton
      href={href}
      label={textContent(children)}
      variant={variants[variant]}
      size={size === "lg" ? "lg" : size === "xs" || size === "sm" ? "sm" : "md"}
      className={cn(variant === "default" && "bg-brand text-brand-foreground hover:brightness-95", className)}
      target={target}
      rel={rel}
    >
      {children}
    </AstryxButton>
  );
}

export { Button, ButtonLink };
