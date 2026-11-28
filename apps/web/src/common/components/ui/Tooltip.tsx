import React, { useState } from "react";

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
  width?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = "top",
  align = "center",
  className = "",
  width = "w-max max-w-sm",
}) => {
  const [isVisible, setIsVisible] = useState(false);

  const getPositionClasses = () => {
    if (position === "top" || position === "bottom") {
      const vert = position === "top" ? "bottom-full mb-2" : "top-full mt-2";
      const horiz =
        align === "start"
          ? "left-0"
          : align === "end"
          ? "right-0"
          : "left-1/2 -translate-x-1/2";
      return `${vert} ${horiz}`;
    }

    // left or right
    const horiz = position === "left" ? "right-full mr-2" : "left-full ml-2";
    const vert =
      align === "start"
        ? "top-0"
        : align === "end"
        ? "bottom-0"
        : "top-1/2 -translate-y-1/2";
    return `${horiz} ${vert}`;
  };

  return (
    <div
      className={`relative inline-flex items-center ${className}`}
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={() => setIsVisible(true)}
      onBlur={() => setIsVisible(false)}
    >
      {children}

      {isVisible && content && (
        <div
          role="tooltip"
          className={`absolute ${getPositionClasses()} z-50 pointer-events-none transition-opacity duration-150 ease-out`}
        >
          <div
            className={`p-3 rounded-xl bg-elevated border border-border-default shadow-2xl text-xs text-content-primary ${width} break-words whitespace-normal font-sans`}
          >
            {content}
          </div>
        </div>
      )}
    </div>
  );
};
