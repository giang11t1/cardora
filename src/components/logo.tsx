import { useId } from "react";

type LogoProps = {
  variant?: "horizontal" | "icon";
  monochrome?: boolean;
  className?: string;
};

export function Logo({ variant = "horizontal", monochrome = false, className = "" }: LogoProps) {
  const iconOnly = variant === "icon";
  const maskId = useId();
  const image = <image href="/images/logo.svg" x="0" y="0" width="340" height="170" />;

  return <svg
    className={`cardora-logo${monochrome ? " cardora-logo--monochrome" : ""} ${className}`}
    xmlns="http://www.w3.org/2000/svg"
    viewBox={iconOnly ? "140 0 60 52" : "50 0 240 150"}
    width={iconOnly ? 40 : 140}
    height={iconOnly ? 40 : 60}
    role="img"
    aria-label="Cardora"
  >
    {monochrome ? <>
      <mask id={maskId} style={{ maskType: "alpha" }} maskUnits="userSpaceOnUse" x="0" y="0" width="340" height="170">{image}</mask>
      <rect x="0" y="0" width="340" height="170" fill="currentColor" mask={`url(#${maskId})`} />
    </> : image}
  </svg>;
}
