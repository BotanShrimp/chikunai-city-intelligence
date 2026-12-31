import type { CityContext } from "../lib/municipality";
import { RegionalBrand } from "./RegionalBrand";
import { sitePath } from "../lib/base";
import { useEffect, useRef } from "react";

import type { AppRoute } from "../lib/routing";

const NAV_ITEMS: ReadonlyArray<{
  id: AppRoute;
  label: string;
  href: string;
}> = [
  { id: "overview", label: "ホーム", href: "/" },
  { id: "regions", label: "地域から探す", href: "/regions/" },
  { id: "themes", label: "テーマから探す", href: "/themes/" },
  { id: "methodology", label: "データライブラリ", href: "/data/" },
];

interface SiteHeaderProps {
  city: CityContext;
  currentRoute: AppRoute;
}

export function SiteHeader({ city, currentRoute }: SiteHeaderProps) {
  const data = document.getElementById("root")?.dataset;
  const active =
    currentRoute === "wards"
      ? "regions"
      : currentRoute === "population" || currentRoute === "finance"
        ? "themes"
        : currentRoute;
  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const isWideRef = useRef<boolean>(false);
  const lastHeaderWidthRef = useRef<number>(0);

  useEffect(() => {
    const header = headerRef.current;
    const inner = innerRef.current;
    const menu = menuRef.current;
    if (!header || !inner || !menu) return;

    const measure = () => {
      const currentWidth = header.getBoundingClientRect().width;
      const wasWide = isWideRef.current;

      if (!wasWide && currentWidth <= lastHeaderWidthRef.current) {
        return;
      }
      lastHeaderWidthRef.current = currentWidth;

      let wasOpen = false;
      try {
        wasOpen = menu.matches(":popover-open");
      } catch {
        wasOpen = false;
      }

      header.classList.add("is-measuring");
      header.classList.add("is-wide");
      menu.removeAttribute("popover");

      const fits = inner.scrollWidth <= inner.clientWidth;
      isWideRef.current = fits;

      if (fits) {
        header.classList.add("is-wide");
        menu.removeAttribute("popover");
      } else {
        header.classList.remove("is-wide");
        menu.setAttribute("popover", "auto");
        if (wasOpen) {
          try {
            menu.showPopover();
          } catch {
            // Ignore if popover API is still loading polyfill
          }
        }
      }

      requestAnimationFrame(() => {
        header.classList.remove("is-measuring");
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(menu);

    return () => {
      observer.disconnect();
    };
  }, []);

  const handleLinkClick = () => {
    const menu = menuRef.current;
    if (menu && !isWideRef.current) {
      try {
        menu.hidePopover();
      } catch {
        // Ignore if not currently open
      }
    }
  };

  return (
    <header ref={headerRef} className="site-header">
      <a
        href="#main-heading"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-heading")?.focus();
        }}
        className="skip-link visually-hidden"
      >
        メインコンテンツへ移動
      </a>
      <div ref={innerRef} className="header-inner">
        <RegionalBrand
          href={sitePath("/")}
          label={city.name}
          parent={
            data?.parent && data.parentName
              ? { href: data.parent, label: data.parentName }
              : undefined
          }
        />
        <nav className="site-nav" aria-label="メイン">
          <button
            className="menu-button"
            type="button"
            popoverTarget="site-menu"
            popoverTargetAction="toggle"
            aria-controls="site-menu"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
            </svg>
            <span>メニュー</span>
          </button>

          <ul
            ref={menuRef}
            id="site-menu"
            className="site-menu"
            {...({ popover: "auto" } as Record<string, string>)}
          >
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <a
                  href={sitePath(item.href)}
                  aria-current={active === item.id ? "page" : undefined}
                  onClick={handleLinkClick}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
