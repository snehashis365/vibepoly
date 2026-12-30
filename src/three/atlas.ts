import * as THREE from 'three';
import { BOARD_SPACES } from '../game/boardData';
import { drawBrandEmblemOnCanvas } from '../game/brandLogos';
import {
  BRAND_LOGO_URLS,
  getCachedBrandLogoImage,
  loadBrandLogoImage,
} from '../game/brandLogoUrls';
import type { SpaceDef } from '../game/types';

export interface TileAtlas {
  texture: THREE.CanvasTexture;
  getUVRect(index: number): { u0: number; v0: number; u1: number; v1: number };
  cancelPending(): void;
}

const COLS = 8;
const ROWS = 5;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawSpaceCell(
  ctx: CanvasRenderingContext2D,
  space: SpaceDef,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const pad = 4;
  const ix = x + pad;
  const iy = y + pad;
  const iw = w - pad * 2;
  const ih = h - pad * 2;

  // Pure crisp white cardstock base so jewel-tone strips & logos pop sharply
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, w, h);

  // Clean crisp border separating adjacent tiles
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 4;
  ctx.strokeRect(ix, iy, iw, ih);

  const isCorner =
    space.kind === 'payday' ||
    space.kind === 'audit' ||
    space.kind === 'cashback' ||
    space.kind === 'go_to_audit';

  if (isCorner) {
    // Rich corner accent ring
    ctx.fillStyle = space.color;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(ix + 6, iy + 6, iw - 12, ih - 12);
    ctx.globalAlpha = 1;

    // Center badge
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.fillStyle = space.color;
    ctx.beginPath();
    ctx.arc(cx, cy - h * 0.08, Math.min(iw, ih) * 0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8F6F2';
    ctx.font = `800 ${Math.round(h * 0.17)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(space.monogram, cx, cy - h * 0.075);

    ctx.fillStyle = '#1B1F27';
    ctx.font = `800 ${Math.round(h * 0.105)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(space.shortName, cx, cy + h * 0.26);

    if (space.kind === 'payday') {
      ctx.fillStyle = '#8B651A';
      ctx.font = `700 ${Math.round(h * 0.062)}px "JetBrains Mono", monospace`;
      ctx.fillText('COLLECT SALARY', cx, cy + h * 0.36, iw * 0.86);
    } else if (space.kind === 'audit') {
      ctx.fillStyle = '#8F2D2D';
      ctx.font = `700 ${Math.round(h * 0.058)}px "JetBrains Mono", monospace`;
      ctx.fillText('IN JAIL / VISITING', cx, cy + h * 0.36, iw * 0.86);
    } else if (space.kind === 'cashback') {
      ctx.fillStyle = '#246B44';
      ctx.font = `700 ${Math.round(h * 0.062)}px "JetBrains Mono", monospace`;
      ctx.fillText('BONUS POT', cx, cy + h * 0.36, iw * 0.86);
    } else if (space.kind === 'go_to_audit') {
      ctx.fillStyle = '#8F2D2D';
      ctx.font = `700 ${Math.round(h * 0.062)}px "JetBrains Mono", monospace`;
      ctx.fillText('MOVE TO #10', cx, cy + h * 0.36, iw * 0.86);
    }
    return;
  }

  // Colored header strip at top of tile (oriented inward toward board center)
  const barH = Math.round(ih * 0.25);
  if (space.kind === 'property') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 2, iy + 2, iw - 4, barH);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(ix + 2, iy + barH, iw - 4, 2);
  } else if (space.kind === 'payment' || space.kind === 'courier') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 2, iy + 2, iw - 4, Math.round(barH * 0.56));
  } else if (space.kind === 'market_news' || space.kind === 'bank_statement') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 2, iy + 2, iw - 4, Math.round(barH * 0.48));
  } else if (space.kind === 'tax') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(ix + 2, iy + 2, iw - 4, Math.round(barH * 0.48));
  }

  // Real-life brand logo inside middle zone (draws loaded internet SVG if ready, else crisp procedural emblem)
  const cx = x + w / 2;
  const badgeY = iy + ih * 0.46;
  const logoSize = Math.min(iw * 0.72, ih * 0.34);
  const logoMeta = BRAND_LOGO_URLS[space.index];
  const logoImg = getCachedBrandLogoImage(space.index);
  let drewLogo = false;

  if (logoImg && logoMeta) {
    try {
      const isWhiteBg = !logoMeta.bg || logoMeta.bg.toUpperCase() === '#FFFFFF';
      const boxW = Math.min(iw * 0.94, logoSize * 1.56);
      const boxH = logoSize * 1.02;
      const r = Math.min(boxW, boxH) * (logoMeta.radius ?? 0.18);
      ctx.save();
      if (!isWhiteBg) {
        drawRoundedRect(ctx, cx - boxW / 2, badgeY - boxH / 2, boxW, boxH, r);
        ctx.fillStyle = logoMeta.bg!;
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const padFrac = isWhiteBg ? Math.min(logoMeta.pad ?? 0.04, 0.04) : (logoMeta.pad ?? 0.1);
      const availW = boxW * (1 - padFrac * 2);
      const availH = boxH * (1 - padFrac * 2);
      const natW = logoImg.naturalWidth || logoImg.width || 100;
      const natH = logoImg.naturalHeight || logoImg.height || 100;
      const ratio = natW > 0 && natH > 0 ? natW / natH : 1;
      let drawW = availW;
      let drawH = drawW / ratio;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * ratio;
      }
      ctx.drawImage(logoImg, cx - drawW / 2, badgeY - drawH / 2, drawW, drawH);
      ctx.restore();
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }

  if (!drewLogo) {
    drewLogo = drawBrandEmblemOnCanvas(ctx, space.index, cx, badgeY, logoSize);
  }
  if (!drewLogo) {
    const badgeR = Math.min(iw, ih) * 0.145;
    ctx.fillStyle = `${space.color}24`;
    drawRoundedRect(ctx, cx - badgeR * 1.15, badgeY - badgeR * 0.85, badgeR * 2.3, badgeR * 1.7, 10);
    ctx.fill();
    ctx.strokeStyle = `${space.color}99`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = space.color;
    ctx.font = `800 ${Math.round(ih * 0.12)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(space.monogram, cx, badgeY + 1);
  }

  // Brand name (wrapped cleanly if > 10 chars)
  ctx.fillStyle = '#0F1319';
  const nameFont = space.shortName.length > 10 ? ih * 0.095 : ih * 0.112;
  ctx.font = `800 ${Math.round(nameFont)}px "Plus Jakarta Sans", sans-serif`;
  const words = space.shortName.split(' ');
  if (words.length >= 2 && space.shortName.length > 9) {
    ctx.fillText(words[0], cx, iy + ih * 0.675);
    ctx.fillText(words.slice(1).join(' '), cx, iy + ih * 0.768);
  } else {
    ctx.fillText(space.shortName, cx, iy + ih * 0.71);
  }

  // Price / fee footer
  ctx.textBaseline = 'middle';
  if (space.price > 0) {
    ctx.fillStyle = '#1F2530';
    ctx.font = `800 ${Math.round(ih * 0.112)}px "JetBrains Mono", monospace`;
    ctx.fillText(`$${space.price}`, cx, iy + ih * 0.89);
  } else if (space.taxAmount) {
    ctx.fillStyle = '#991B1B';
    ctx.font = `800 ${Math.round(ih * 0.1)}px "JetBrains Mono", monospace`;
    ctx.fillText(`PAY $${space.taxAmount}`, cx, iy + ih * 0.89);
  } else if (space.kind === 'market_news') {
    ctx.fillStyle = '#9A4D12';
    ctx.font = `800 ${Math.round(ih * 0.082)}px "DM Sans", sans-serif`;
    ctx.fillText('DRAW CARD', cx, iy + ih * 0.89);
  } else if (space.kind === 'bank_statement') {
    ctx.fillStyle = '#1D4ED8';
    ctx.font = `800 ${Math.round(ih * 0.082)}px "DM Sans", sans-serif`;
    ctx.fillText('DRAW CARD', cx, iy + ih * 0.89);
  }
}

/** Bakes all 40 real-world brand tiles into ONE crisp compact texture atlas, refreshing live as internet logos load. */
export function buildTileAtlas(
  atlasSize = 2048,
  anisotropy = 4,
  onLogoUpdate?: () => void
): TileAtlas {
  const canvas = document.createElement('canvas');
  canvas.width = atlasSize;
  canvas.height = atlasSize;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, atlasSize, atlasSize);

  const cellW = atlasSize / COLS;
  const cellH = atlasSize / ROWS;

  for (const space of BOARD_SPACES) {
    const col = space.index % COLS;
    const row = Math.floor(space.index / COLS);
    drawSpaceCell(ctx, space, col * cellW, row * cellH, cellW, cellH);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  let cancelled = false;
  let flushTimer: number | null = null;
  const pendingRepaint = new Set<number>();

  const flushRepaints = () => {
    flushTimer = null;
    if (cancelled || pendingRepaint.size === 0) return;
    for (const idx of pendingRepaint) {
      const space = BOARD_SPACES[idx];
      if (!space) continue;
      const col = space.index % COLS;
      const row = Math.floor(space.index / COLS);
      drawSpaceCell(ctx, space, col * cellW, row * cellH, cellW, cellH);
    }
    pendingRepaint.clear();
    texture.needsUpdate = true;
    onLogoUpdate?.();
  };

  for (const space of BOARD_SPACES) {
    if (!BRAND_LOGO_URLS[space.index]) continue;
    if (getCachedBrandLogoImage(space.index)) continue;
    void loadBrandLogoImage(space.index).then((img) => {
      if (cancelled || !img) return;
      pendingRepaint.add(space.index);
      if (flushTimer === null) {
        flushTimer = window.setTimeout(flushRepaints, 120);
      }
    });
  }

  const padU = 2 / atlasSize;
  const padV = 2 / atlasSize;

  return {
    texture,
    getUVRect(index: number) {
      const col = index % COLS;
      const row = Math.floor(index / COLS);
      const u0 = col / COLS + padU;
      const u1 = (col + 1) / COLS - padU;
      // Canvas Y=0 is top; UV V=1 is top
      const v1 = 1 - row / ROWS - padV;
      const v0 = 1 - (row + 1) / ROWS + padV;
      return { u0, v0, u1, v1 };
    },
    cancelPending() {
      cancelled = true;
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
    },
  };
}

/** Creates the tactile center tabletop emblem texture (VibePoly logo + card deck wells). */
export function buildCenterBoardTexture(size = 1024, anisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Classic vibrant mint-sage Monopoly board center felt
  ctx.fillStyle = '#B8D6B9';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural grid lines
  ctx.strokeStyle = 'rgba(20, 48, 30, 0.06)';
  ctx.lineWidth = 2;
  const step = size / 16;
  for (let i = step; i < size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Outer brass inlay border
  ctx.strokeStyle = '#B98827';
  ctx.lineWidth = size * 0.01;
  ctx.strokeRect(size * 0.03, size * 0.03, size * 0.94, size * 0.94);

  ctx.strokeStyle = 'rgba(20, 40, 28, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(size * 0.048, size * 0.048, size * 0.904, size * 0.904);

  // Market News deck mat (top-left diagonal)
  ctx.save();
  ctx.translate(size * 0.26, size * 0.26);
  ctx.rotate(-Math.PI / 4);
  drawRoundedRect(ctx, -size * 0.145, -size * 0.095, size * 0.29, size * 0.19, 14);
  ctx.fillStyle = '#FFEDD5';
  ctx.fill();
  ctx.strokeStyle = '#EA580C';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#C2410C';
  ctx.font = `800 ${Math.round(size * 0.028)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MARKET NEWS', 0, -size * 0.014);
  ctx.fillStyle = '#9A3412';
  ctx.font = `700 ${Math.round(size * 0.017)}px "DM Sans", sans-serif`;
  ctx.fillText('GLOBAL EVENTS', 0, size * 0.025);
  ctx.restore();

  // Bank Statement deck mat (bottom-right diagonal)
  ctx.save();
  ctx.translate(size * 0.74, size * 0.74);
  ctx.rotate(-Math.PI / 4);
  drawRoundedRect(ctx, -size * 0.145, -size * 0.095, size * 0.29, size * 0.19, 14);
  ctx.fillStyle = '#DBEAFE';
  ctx.fill();
  ctx.strokeStyle = '#1D4ED8';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#1E40AF';
  ctx.font = `800 ${Math.round(size * 0.026)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BANK STATEMENT', 0, -size * 0.014);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = `700 ${Math.round(size * 0.017)}px "DM Sans", sans-serif`;
  ctx.fillText('TREASURY DECK', 0, size * 0.025);
  ctx.restore();

  // Subtle recessed dice tray ring in the exact center
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.195, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 52, 34, 0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(185, 136, 39, 0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Bold crimson-gold / navy center emblem banner
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  drawRoundedRect(ctx, -size * 0.26, -size * 0.068, size * 0.52, size * 0.136, 16);
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(size * 0.072)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VIBEPOLY', 0, -size * 0.008);

  ctx.fillStyle = '#FEF08A';
  ctx.font = `800 ${Math.round(size * 0.017)}px "JetBrains Mono", monospace`;
  ctx.fillText('GLOBAL BRANDS EDITION', 0, size * 0.042);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Creates a procedural dice face canvas texture with crisp recessed pips. */
export function buildDieFaceTexture(pips: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F8F5EE';
  ctx.fillRect(0, 0, size, size);

  // Soft beveled face border
  ctx.strokeStyle = '#DED8CA';
  ctx.lineWidth = 10;
  drawRoundedRect(ctx, 10, 10, size - 20, size - 20, 34);
  ctx.stroke();

  const pipColor = pips === 1 ? '#B91C1C' : '#181B22';
  const r = pips === 1 ? 28 : 22;
  const c = size / 2;
  const lo = 68;
  const hi = size - 68;

  const coords: Record<number, [number, number][]> = {
    1: [[c, c]],
    2: [[lo, lo], [hi, hi]],
    3: [[lo, lo], [c, c], [hi, hi]],
    4: [[lo, lo], [hi, lo], [lo, hi], [hi, hi]],
    5: [[lo, lo], [hi, lo], [c, c], [lo, hi], [hi, hi]],
    6: [[lo, lo], [hi, lo], [lo, c], [hi, c], [lo, hi], [hi, hi]],
  };

  for (const [px, py] of coords[pips] ?? []) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = pipColor;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Creates a soft radial contact shadow disc texture for grounded miniatures. */
export function buildContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.52)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Returns high-contrast ink (#111827 or #FFFFFF) for a given hex fill color. */
function getContrastInk(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.56 ? '#111827' : '#FFFFFF';
}

/** Creates a crisp overhead location-pin blip badge showing the player's initial and high-contrast color. */
export function buildPlayerPinTexture(initial: string, accentColor: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = 48;
  const r = 38;

  // Crisp soft drop shadow so the pin pops over white tiles
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;

  // White outer pointer teardrop
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, Math.PI * 0.78, Math.PI * 0.22, false);
  ctx.lineTo(cx, 118);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Inner accent color teardrop
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - 17, cy + r - 8);
  ctx.lineTo(cx + 17, cy + r - 8);
  ctx.lineTo(cx, 108);
  ctx.closePath();
  ctx.fill();

  // Subtle dark hairline around the inner circle for crisp separation
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Bold initial letter
  ctx.fillStyle = getContrastInk(accentColor);
  ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initial.slice(0, 2).toUpperCase(), cx, cy + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
