import React from "react";
import { cn } from "../../lib/utils";

interface HeadingProps extends React.HTMLAttributes<HTMLHeadingElement> {
  level?: 1 | 2 | 3 | 4;
}

export const Heading: React.FC<HeadingProps> = ({
  children,
  className,
  level = 2,
  ...props
}) => {
  const styles = {
    1: "text-2xl font-bold tracking-tight text-content-primary",
    2: "text-xl font-bold tracking-tight text-content-primary",
    3: "text-base font-semibold text-content-primary",
    4: "text-sm font-semibold text-content-secondary",
  }[level];

  const Tag = `h${level}` as React.ElementType;

  return (
    <Tag className={cn(styles, className)} {...props}>
      {children}
    </Tag>
  );
};
