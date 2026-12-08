import lightIconUrl from "../assets/favicon.svg?no-inline";
import darkIconUrl from "../assets/favicon-dark.svg?no-inline";
import lightMarkUrl from "../assets/logo-mark.svg?no-inline";
import darkMarkUrl from "../assets/logo-mark-dark.svg?no-inline";
import type { ThemeMode } from "../theme";

const FAVICONS: Record<ThemeMode, string> = { light: lightIconUrl, dark: darkIconUrl };

function setIconLink(rel: string, href: string, marker: string) {
  let link = document.querySelector<HTMLLinkElement>(`link[data-warehouse06-${marker}]`);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    link.type = "image/svg+xml";
    link.setAttribute(`data-warehouse06-${marker}`, "");
    document.head.appendChild(link);
  }
  link.href = href;
}

export function applyFavicon(mode: ThemeMode) {
  const mark = mode === "dark" ? darkMarkUrl : lightMarkUrl;
  setIconLink("icon", FAVICONS[mode], "favicon");
  setIconLink("apple-touch-icon", mark, "apple-touch");
}
