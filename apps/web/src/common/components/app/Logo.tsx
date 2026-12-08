import React from "react";

interface AppLogoProps {
  className?: string;
  size?: number;
  showText?: boolean;
  hideTextOnMobile?: boolean;
  compactOnMobile?: boolean;
}

export const AppLogo: React.FC<AppLogoProps> = ({
  className = "",
  size = 28,
  showText = true,
  hideTextOnMobile = false,
  compactOnMobile = false,
}) => {
  return (
    <div
      className={`flex items-center select-none ${
        compactOnMobile ? "gap-2 sm:gap-2.5" : "gap-2.5"
      } ${className}`}
    >
      {/* Pinwheel SVG */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 drop-shadow-xs ${
          compactOnMobile ? "h-[26px] w-[26px] sm:h-[30px] sm:w-[30px]" : ""
        }`}
      >
        {/* Top Petal - Red/Coral */}
        <path
          d="M50 8C38.95 8 30 16.95 30 28V50H50C61.05 50 70 41.05 70 30C70 18.95 61.05 8 50 8Z"
          fill="#f87171"
        />
        {/* Right Petal - Amber/Yellow */}
        <path
          d="M92 50C92 38.95 83.05 30 72 30H50V50C50 61.05 58.95 70 70 70C81.05 70 92 61.05 92 50Z"
          fill="#fbbf24"
        />
        {/* Bottom Petal - Emerald/Green */}
        <path
          d="M50 92C61.05 92 70 83.05 70 72V50H50C38.95 50 30 58.95 30 70C30 81.05 38.95 92 50 92Z"
          fill="#34d399"
        />
        {/* Left Petal - Blue */}
        <path
          d="M8 50C8 61.05 16.95 70 28 70H50V50C50 38.95 41.05 30 30 30C18.95 30 8 38.95 8 50Z"
          fill="#38bdf8"
        />
      </svg>

      {showText && (
        <span
          className={`font-bold tracking-tight text-content-primary font-sans ${
            compactOnMobile ? "text-base sm:text-lg" : "text-lg"
          } ${
            hideTextOnMobile
              ? "hidden sm:inline"
              : compactOnMobile
                ? "hidden min-[360px]:inline"
                : ""
          }`}
        >
          PrivateGL
        </span>
      )}
    </div>
  );
};
