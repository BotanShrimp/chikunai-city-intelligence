export function RegionalBrand({
  href,
  label,
  parent,
}: {
  href: string;
  label: string;
  parent?: { label: string; href: string };
}) {
  return (
    <div className="region-brand">
      {parent && (
        <a className="parent-link" href={parent.href}>
          {parent.label}
        </a>
      )}
      <a className="site-logo" href={href}>
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <rect x="3" y="10" width="4" height="11" rx="1" />
          <rect x="10" y="5" width="4" height="16" rx="1" />
          <rect x="17" y="13" width="4" height="8" rx="1" />
        </svg>
        <span>{label}</span>
      </a>
    </div>
  );
}
