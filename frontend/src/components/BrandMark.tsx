import lightMarkUrl from "../assets/logo-mark.svg?no-inline";
import darkMarkUrl from "../assets/logo-mark-dark.svg?no-inline";
import { useThemeMode } from "../context/ThemeContext";

const MARKS = { light: lightMarkUrl, dark: darkMarkUrl } as const;

type BrandMarkProps = {
  className?: string;
  width?: number;
  height?: number;
};

export default function BrandMark({ className, width = 32, height = 32 }: BrandMarkProps) {
  const { mode } = useThemeMode();

  return (
    <img
      src={MARKS[mode]}
      alt=""
      width={width}
      height={height}
      className={className}
      decoding="async"
    />
  );
}
