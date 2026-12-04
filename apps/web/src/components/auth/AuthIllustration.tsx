// Decorative crop for the sign-in split layout (M12). Uses the pre-built hero files from T1201; the 1536 px source is
// landscape (3:2) and the column is portrait, so object-cover keeps the full height and crops sideways. At
// object-position 40% the crop holds the server (centre-left) and the busser (centre), the two faces that matter.

export const AUTH_ILLUSTRATION = { width: 1536, height: 1024 } as const;

/** Desktop only (≥ 1024 px). Hidden below that, and lazy, so phones never download it. */
export function AuthIllustration() {
  return (
    <div aria-hidden="true" className="relative hidden min-h-full overflow-hidden bg-muted lg:block">
      <picture>
        <source
          type="image/avif"
          srcSet="/brand/hero-960.avif 960w, /brand/hero-1536.avif 1536w"
          sizes="50vw"
        />
        <source
          type="image/webp"
          srcSet="/brand/hero-960.webp 960w, /brand/hero-1536.webp 1536w"
          sizes="50vw"
        />
        <img
          src="/brand/hero-960.webp"
          alt=""
          width={AUTH_ILLUSTRATION.width}
          height={AUTH_ILLUSTRATION.height}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-[40%_50%]"
        />
      </picture>
    </div>
  );
}
