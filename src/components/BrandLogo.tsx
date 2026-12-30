import { useEffect, useRef, useState } from 'react';
import { drawBrandEmblemOnCanvas } from '../game/brandLogos';
import { BRAND_LOGO_URLS } from '../game/brandLogoUrls';

interface BrandLogoProps {
  spaceIndex: number;
  size?: number;
  className?: string;
  alt?: string;
  compactPad?: boolean;
}

/**
 * Renders the locally bundled real-life SVG brand logo asset,
 * with procedural Canvas2D fallback only if the asset fails to decode.
 */
export function BrandLogo({
  spaceIndex,
  size = 28,
  className = '',
  alt = '',
  compactPad = false,
}: BrandLogoProps) {
  const meta = BRAND_LOGO_URLS[spaceIndex];
  const [failed, setFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setFailed(false);
  }, [spaceIndex]);

  const useCanvasFallback = failed || !meta?.url;

  useEffect(() => {
    if (!useCanvasFallback) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, px, px);
    drawBrandEmblemOnCanvas(ctx, spaceIndex, px / 2, px / 2, px * 0.92);
  }, [spaceIndex, size, useCanvasFallback]);

  if (useCanvasFallback) {
    return (
      <canvas
        ref={canvasRef}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        style={{ width: size, height: size }}
        className={`shrink-0 block ${className}`}
      />
    );
  }

  const padFrac = compactPad ? Math.min(meta.pad ?? 0.08, 0.03) : (meta.pad ?? 0.08);
  const padPx = compactPad ? Math.round(size * padFrac) : Math.max(1, Math.round(size * padFrac));
  const radiusPct = Math.round((meta.radius ?? 0.16) * 100);

  return (
    <span
      style={{
        width: size,
        height: size,
        backgroundColor: meta.bg ?? '#FFFFFF',
        padding: padPx,
        borderRadius: `${radiusPct}%`,
      }}
      className={`shrink-0 inline-flex items-center justify-center overflow-hidden shadow-sm border border-black/10 ${className}`}
    >
      <img
        src={meta.url}
        alt={alt}
        aria-hidden={alt ? undefined : true}
        decoding="async"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain block select-none"
      />
    </span>
  );
}
