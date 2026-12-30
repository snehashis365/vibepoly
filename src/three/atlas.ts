import * as THREE from 'three';
import { BOARD_SPACES } from '../game/boardData';
import { drawBrandEmblemOnCanvas } from '../game/brandLogos';
import {
  BRAND_LOGO_URLS,
  getCachedBrandLogoImage,
  loadBrandLogoImage,
} from '../game/brandLogoUrls';
import { formatCompactINR } from '../game/currency';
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

function drawPaydayCornerArt(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  // Bright green + gold cash burst
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#DCFCE7';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Back banknote
  ctx.save();
  ctx.rotate(-0.24);
  drawRoundedRect(ctx, -r * 0.9, -r * 0.45, r * 1.65, r * 0.85, r * 0.14);
  ctx.fillStyle = '#15803D';
  ctx.fill();
  ctx.strokeStyle = '#052E16';
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.stroke();
  ctx.restore();

  // Front banknote bundle with gold band
  ctx.save();
  ctx.rotate(0.14);
  drawRoundedRect(ctx, -r * 0.85, -r * 0.4, r * 1.7, r * 0.9, r * 0.14);
  ctx.fillStyle = '#22C55E';
  ctx.fill();
  ctx.strokeStyle = '#052E16';
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.stroke();
  ctx.fillStyle = '#FDE047';
  ctx.fillRect(-r * 0.22, -r * 0.4, r * 0.44, r * 0.9);
  ctx.strokeStyle = '#854D0E';
  ctx.strokeRect(-r * 0.22, -r * 0.4, r * 0.44, r * 0.9);
  ctx.fillStyle = '#713F12';
  ctx.font = `900 ${Math.round(r * 0.62)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('₹', 0, r * 0.06);
  ctx.restore();

  // Floating coins
  const drawCoin = (x: number, y: number, cr: number) => {
    ctx.beginPath();
    ctx.arc(x, y, cr, 0, Math.PI * 2);
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#854D0E';
    ctx.lineWidth = Math.max(2, cr * 0.22);
    ctx.stroke();
    ctx.fillStyle = '#713F12';
    ctx.font = `900 ${Math.round(cr * 1.2)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₹', x, y + 1);
  };
  drawCoin(-r * 0.72, -r * 0.64, r * 0.34);
  drawCoin(r * 0.76, -r * 0.58, r * 0.36);
  ctx.restore();
}

function drawJailCornerArt(ctx: CanvasRenderingContext2D, ix: number, iy: number, iw: number, ih: number) {
  // Warm amber Just Visiting walkway
  ctx.fillStyle = '#FEF3C7';
  ctx.fillRect(ix + 5, iy + 5, iw - 10, ih - 10);

  // Subtle dashed amber walkway markings
  ctx.save();
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.28)';
  ctx.lineWidth = 3;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.moveTo(ix + iw * 0.14, iy + ih * 0.08);
  ctx.lineTo(ix + iw * 0.14, iy + ih * 0.84);
  ctx.lineTo(ix + iw * 0.9, iy + ih * 0.84);
  ctx.stroke();
  ctx.restore();

  // Dark stone brick Jail Cell in upper-right quadrant
  const cellX = ix + iw * 0.24;
  const cellY = iy + ih * 0.08;
  const cellW = iw * 0.67;
  const cellH = ih * 0.6;
  drawRoundedRect(ctx, cellX, cellY, cellW, cellH, 10);
  const bgGrad = ctx.createLinearGradient(cellX, cellY, cellX, cellY + cellH);
  bgGrad.addColorStop(0, '#0F172A');
  bgGrad.addColorStop(1, '#334155');
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Staggered stone brick lines inside cell
  ctx.save();
  drawRoundedRect(ctx, cellX + 2, cellY + 2, cellW - 4, cellH - 4, 8);
  ctx.clip();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 2;
  const brickRows = 4;
  for (let r = 1; r < brickRows; r++) {
    const by = cellY + (cellH * r) / brickRows;
    ctx.beginPath();
    ctx.moveTo(cellX, by);
    ctx.lineTo(cellX + cellW, by);
    ctx.stroke();
    const offset = r % 2 === 0 ? 0 : cellW / 6;
    for (let c = 1; c < 3; c++) {
      const bx = cellX + (cellW * c) / 3 + offset * 0.5;
      ctx.beginPath();
      ctx.moveTo(bx, by - cellH / brickRows);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }
  // Overhead spotlight cone
  const spot = ctx.createRadialGradient(
    cellX + cellW * 0.5,
    cellY + cellH * 0.25,
    cellW * 0.05,
    cellX + cellW * 0.5,
    cellY + cellH * 0.35,
    cellW * 0.55
  );
  spot.addColorStop(0, 'rgba(254, 240, 138, 0.3)');
  spot.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = spot;
  ctx.fillRect(cellX, cellY, cellW, cellH);

  // Cheeky striped prisoner inside cell
  const px = cellX + cellW * 0.5;
  const py = cellY + cellH * 0.45;
  const hr = cellW * 0.19;
  // Striped torso
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.arc(px, cellY + cellH * 0.94, cellW * 0.28, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(px - cellW * 0.23, cellY + cellH * 0.72, cellW * 0.46, 7);
  ctx.fillRect(px - cellW * 0.25, cellY + cellH * 0.84, cellW * 0.5, 7);

  // Head + striped cap
  ctx.beginPath();
  ctx.arc(px, py, hr, 0, Math.PI * 2);
  ctx.fillStyle = '#FCD34D';
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Prisoner cap
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.arc(px, py - hr * 0.15, hr * 1.03, Math.PI * 1.08, Math.PI * 1.92);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(px - hr * 0.85, py - hr * 0.58, hr * 1.7, hr * 0.22);

  // Expressive eyes, furrowed brows & cheeky grin
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px - hr * 0.58, py - hr * 0.2);
  ctx.lineTo(px - hr * 0.16, py - hr * 0.08);
  ctx.moveTo(px + hr * 0.58, py - hr * 0.2);
  ctx.lineTo(px + hr * 0.16, py - hr * 0.08);
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(px - hr * 0.36, py + hr * 0.08, hr * 0.22, 0, Math.PI * 2);
  ctx.arc(px + hr * 0.36, py + hr * 0.08, hr * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(px - hr * 0.3, py + hr * 0.09, hr * 0.11, 0, Math.PI * 2);
  ctx.arc(px + hr * 0.42, py + hr * 0.09, hr * 0.11, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(px, py + hr * 0.32, hr * 0.38, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();

  // Cell outer frame
  drawRoundedRect(ctx, cellX, cellY, cellW, cellH, 10);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Thick metallic chrome steel bars with specular gradient
  const barW = Math.max(7, cellW * 0.058);
  for (let i = 1; i <= 5; i++) {
    const bx = cellX + (cellW * i) / 6;
    const barGrad = ctx.createLinearGradient(bx - barW / 2, 0, bx + barW / 2, 0);
    barGrad.addColorStop(0, '#475569');
    barGrad.addColorStop(0.42, '#F1F5F9');
    barGrad.addColorStop(1, '#334155');
    ctx.fillStyle = barGrad;
    ctx.fillRect(bx - barW / 2, cellY + 2, barW, cellH - 4);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(bx - barW / 2, cellY + 2, barW, cellH - 4);
  }

  // Horizontal bolted steel crossbeam
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(cellX + 2, cellY + cellH * 0.27, cellW - 4, 9);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.strokeRect(cellX + 2, cellY + cellH * 0.27, cellW - 4, 9);
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cellX + 12, cellY + cellH * 0.27 + 4.5, 2.2, 0, Math.PI * 2);
  ctx.arc(cellX + cellW - 12, cellY + cellH * 0.27 + 4.5, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Prisoner stubby hands gripping two bars
  for (const hx of [cellX + (cellW * 2) / 6, cellX + (cellW * 4) / 6]) {
    ctx.beginPath();
    ctx.arc(hx, cellY + cellH * 0.56, barW * 0.85, 0, Math.PI * 2);
    ctx.fillStyle = '#FCD34D';
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Brass padlock hanging on right side
  const lockX = cellX + cellW * 0.78;
  const lockY = cellY + cellH * 0.66;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(lockX + 10, lockY, 8, Math.PI, 0);
  ctx.stroke();
  drawRoundedRect(ctx, lockX, lockY, 20, 18, 4);
  ctx.fillStyle = '#F59E0B';
  ctx.fill();
  ctx.strokeStyle = '#78350F';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = '#451A03';
  ctx.beginPath();
  ctx.arc(lockX + 10, lockY + 8, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Bold IN JAIL crimson ribbon inside cell
  drawRoundedRect(ctx, cellX + cellW * 0.08, cellY + cellH * 0.69, cellW * 0.65, cellH * 0.23, 6);
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(ih * 0.084)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IN JAIL', cellX + cellW * 0.405, cellY + cellH * 0.805, cellW * 0.56);

  // Just Visiting side label (vertical on left) + bottom label
  ctx.save();
  ctx.translate(ix + iw * 0.13, iy + ih * 0.39);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#92400E';
  ctx.font = `900 ${Math.round(ih * 0.064)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JUST', 0, 0);
  ctx.restore();

  ctx.fillStyle = '#92400E';
  ctx.font = `900 ${Math.round(ih * 0.08)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JUST VISITING', ix + iw * 0.55, iy + ih * 0.84, iw * 0.78);
}

function drawCasinoCornerArt(ctx: CanvasRenderingContext2D, ix: number, iy: number, iw: number, ih: number) {
  // Deep royal purple + gold neon casino base
  drawRoundedRect(ctx, ix + 5, iy + 5, iw - 10, ih - 10, 8);
  ctx.fillStyle = '#3B0764';
  ctx.fill();
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 5;
  ctx.stroke();

  const cx = ix + iw / 2;
  const cy = iy + ih * 0.38;
  const s = Math.min(iw, ih) * 0.32;

  // Playing card behind
  ctx.save();
  ctx.translate(cx - s * 0.42, cy);
  ctx.rotate(-0.24);
  drawRoundedRect(ctx, -s * 0.45, -s * 0.62, s * 0.9, s * 1.24, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#DC2626';
  ctx.font = `900 ${Math.round(s * 0.62)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♥', 0, -s * 0.1);
  ctx.restore();

  // Bright red lucky die
  ctx.save();
  ctx.translate(cx + s * 0.25, cy + s * 0.06);
  ctx.rotate(0.2);
  drawRoundedRect(ctx, -s * 0.52, -s * 0.52, s * 1.04, s * 1.04, 12);
  ctx.fillStyle = '#EF4444';
  ctx.fill();
  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  for (const [dx, dy] of [[-0.24, -0.24], [0.24, -0.24], [0, 0], [-0.24, 0.24], [0.24, 0.24]]) {
    ctx.beginPath();
    ctx.arc(dx * s, dy * s, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Poker chip at bottom-left of artwork
  ctx.beginPath();
  ctx.arc(cx - s * 0.68, cy + s * 0.65, s * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = '#10B981';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#FEF08A';
  ctx.font = `900 ${Math.round(s * 0.38)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('₹', cx - s * 0.68, cy + s * 0.67);

  ctx.fillStyle = '#FEF08A';
  ctx.font = `900 ${Math.round(ih * 0.125)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CASINO', cx, iy + ih * 0.78);
  ctx.fillStyle = '#E9D5FF';
  ctx.font = `800 ${Math.round(ih * 0.064)}px "JetBrains Mono", monospace`;
  ctx.fillText('PICK 1–3 & ROLL', cx, iy + ih * 0.89);
}

function drawGoToJailCornerArt(ctx: CanvasRenderingContext2D, ix: number, iy: number, iw: number, ih: number) {
  // Flashing red/blue police siren backdrop
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(ix + 5, iy + 5, iw - 10, ih - 10);

  const sirenRed = ctx.createRadialGradient(ix + iw * 0.18, iy + ih * 0.2, 4, ix + iw * 0.18, iy + ih * 0.2, iw * 0.58);
  sirenRed.addColorStop(0, 'rgba(239, 68, 68, 0.38)');
  sirenRed.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = sirenRed;
  ctx.fillRect(ix + 5, iy + 5, iw - 10, ih - 10);

  const sirenBlue = ctx.createRadialGradient(ix + iw * 0.82, iy + ih * 0.2, 4, ix + iw * 0.82, iy + ih * 0.2, iw * 0.58);
  sirenBlue.addColorStop(0, 'rgba(37, 99, 235, 0.35)');
  sirenBlue.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = sirenBlue;
  ctx.fillRect(ix + 5, iy + 5, iw - 10, ih - 10);

  // Siren light dots
  ctx.beginPath();
  ctx.arc(ix + iw * 0.17, iy + ih * 0.16, iw * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = '#EF4444';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ix + iw * 0.83, iy + ih * 0.16, iw * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = '#2563EB';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.stroke();

  const cx = ix + iw / 2;
  const cy = iy + ih * 0.39;
  const r = Math.min(iw, ih) * 0.195;

  // Dangling silver handcuffs on left
  ctx.save();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx - r * 1.48, cy + r * 0.65, r * 0.27, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - r * 1.72, cy + r * 1.12, r * 0.23, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Uniform shoulders
  ctx.fillStyle = '#1E3A8A';
  ctx.beginPath();
  ctx.arc(cx, cy + r * 1.48, r * 1.32, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Gold shoulder epaulets
  drawRoundedRect(ctx, cx - r * 1.16, cy + r * 0.86, r * 0.48, r * 0.18, 4);
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.strokeStyle = '#854D0E';
  ctx.lineWidth = 2;
  ctx.stroke();
  drawRoundedRect(ctx, cx + r * 0.68, cy + r * 0.86, r * 0.48, r * 0.18, 4);
  ctx.fill();
  ctx.stroke();

  // White collar & crimson tie
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.32, cy + r * 0.72);
  ctx.lineTo(cx, cy + r * 1.05);
  ctx.lineTo(cx + r * 0.32, cy + r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.12, cy + r * 0.94);
  ctx.lineTo(cx + r * 0.12, cy + r * 0.94);
  ctx.lineTo(cx + r * 0.18, cy + r * 1.42);
  ctx.lineTo(cx, cy + r * 1.54);
  ctx.lineTo(cx - r * 0.18, cy + r * 1.42);
  ctx.closePath();
  ctx.fill();

  // Brass star badge
  ctx.beginPath();
  const bx = cx - r * 0.56;
  const by = cy + r * 1.24;
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r * 0.22 : r * 0.1;
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const px = bx + Math.cos(ang) * rad;
    const py = by + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.strokeStyle = '#854D0E';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Ears + Head
  ctx.fillStyle = '#FDBA74';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx - r * 0.85, cy + r * 0.04, r * 0.2, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.85, cy + r * 0.04, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.fillStyle = '#FDBA74';
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Peaked police cap + gold band + glossy curved visor
  ctx.fillStyle = '#1D4ED8';
  ctx.beginPath();
  ctx.moveTo(cx - r * 1.02, cy - r * 0.44);
  ctx.quadraticCurveTo(cx, cy - r * 1.56, cx + r * 1.02, cy - r * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(cx - r * 0.96, cy - r * 0.62, r * 1.92, r * 0.2);
  ctx.strokeStyle = '#854D0E';
  ctx.lineWidth = 1.8;
  ctx.strokeRect(cx - r * 0.96, cy - r * 0.62, r * 1.92, r * 0.2);
  // Curved visor
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.moveTo(cx - r * 1.02, cy - r * 0.44);
  ctx.quadraticCurveTo(cx, cy - r * 0.14, cx + r * 1.02, cy - r * 0.44);
  ctx.quadraticCurveTo(cx, cy - r * 0.3, cx - r * 1.02, cy - r * 0.44);
  ctx.closePath();
  ctx.fill();
  // Cap crest
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.92, r * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.strokeStyle = '#854D0E';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.92, r * 0.09, 0, Math.PI * 2);
  ctx.fillStyle = '#1E3A8A';
  ctx.fill();

  // Stern brows & expressive eyes + rosy cheeks
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.56, cy - r * 0.14);
  ctx.lineTo(cx - r * 0.14, cy - r * 0.02);
  ctx.moveTo(cx + r * 0.56, cy - r * 0.14);
  ctx.lineTo(cx + r * 0.14, cy - r * 0.02);
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(cx - r * 0.32, cy + r * 0.1, r * 0.18, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.32, cy + r * 0.1, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx - r * 0.3, cy + r * 0.1, r * 0.1, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.34, cy + r * 0.1, r * 0.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(248, 113, 113, 0.45)';
  ctx.beginPath();
  ctx.arc(cx - r * 0.55, cy + r * 0.34, r * 0.14, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.55, cy + r * 0.34, r * 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Iconic curled handlebar mustache
  ctx.fillStyle = '#29150A';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.78, cy + r * 0.36);
  ctx.quadraticCurveTo(cx - r * 0.38, cy + r * 0.16, cx, cy + r * 0.38);
  ctx.quadraticCurveTo(cx + r * 0.38, cy + r * 0.16, cx + r * 0.78, cy + r * 0.36);
  ctx.quadraticCurveTo(cx + r * 0.86, cy + r * 0.62, cx + r * 0.52, cy + r * 0.62);
  ctx.quadraticCurveTo(cx + r * 0.25, cy + r * 0.6, cx, cy + r * 0.46);
  ctx.quadraticCurveTo(cx - r * 0.25, cy + r * 0.6, cx - r * 0.52, cy + r * 0.62);
  ctx.quadraticCurveTo(cx - r * 0.86, cy + r * 0.62, cx - r * 0.78, cy + r * 0.36);
  ctx.fill();

  // White-gloved hand & shiny whistle with comic tweet waves
  ctx.beginPath();
  ctx.arc(cx + r * 1.18, cy + r * 0.74, r * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + r * 1.46, cy + r * 0.42, r * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(cx + r * 1.0, cy + r * 0.28, r * 0.35, r * 0.18);
  ctx.strokeRect(cx + r * 1.0, cy + r * 0.28, r * 0.35, r * 0.18);

  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx + r * 1.62, cy + r * 0.26, r * 0.35, -0.7, 0.5);
  ctx.stroke();

  // Bold GO TO JAIL crimson banner ribbon
  drawRoundedRect(ctx, ix + iw * 0.1, iy + ih * 0.71, iw * 0.8, ih * 0.15, 7);
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(ih * 0.092)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GO TO JAIL', cx, iy + ih * 0.788, iw * 0.72);

  ctx.fillStyle = '#1E3A8A';
  ctx.font = `800 ${Math.round(ih * 0.056)}px "JetBrains Mono", monospace`;
  ctx.fillText('BUSTED · #10', cx, iy + ih * 0.91, iw * 0.76);
}

function drawSpecialSmallTileArt(
  ctx: CanvasRenderingContext2D,
  space: SpaceDef,
  cx: number,
  cy: number,
  size: number
) {
  const s = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);

  if (space.kind === 'tax' && space.index === 4) {
    // Taxman Raid: piggy bank + flying ₹ + magnifying glass
    drawRoundedRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.28);
    ctx.fillStyle = '#FEE2E2';
    ctx.fill();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-s * 0.12, s * 0.12, s * 0.6, s * 0.45, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#F472B6';
    ctx.fill();
    ctx.strokeStyle = '#831843';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(-s * 0.3, -s * 0.65, s * 0.58, s * 0.32);
    ctx.fillStyle = '#FEF08A';
    ctx.font = `900 ${Math.round(s * 0.3)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₹', -s * 0.01, -s * 0.48);
    ctx.beginPath();
    ctx.arc(s * 0.55, s * 0.2, s * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(186,230,253,0.75)';
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (space.kind === 'tax' && space.index === 38) {
    // Bling Tax: crown + sparkling diamond
    drawRoundedRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.28);
    ctx.fillStyle = '#F3E8FF';
    ctx.fill();
    ctx.strokeStyle = '#9333EA';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.48, -s * 0.22);
    ctx.lineTo(-s * 0.36, -s * 0.66);
    ctx.lineTo(0, -s * 0.38);
    ctx.lineTo(s * 0.36, -s * 0.66);
    ctx.lineTo(s * 0.48, -s * 0.22);
    ctx.closePath();
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#854D0E';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, s * 0.68);
    ctx.lineTo(-s * 0.62, s * 0.06);
    ctx.lineTo(-s * 0.34, -s * 0.16);
    ctx.lineTo(s * 0.34, -s * 0.16);
    ctx.lineTo(s * 0.62, s * 0.06);
    ctx.closePath();
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
    ctx.strokeStyle = '#0C4A6E';
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (space.kind === 'bank_statement') {
    // SMS Alert! phone + green ping bubble
    drawRoundedRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.28);
    ctx.fillStyle = '#DBEAFE';
    ctx.fill();
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 3;
    ctx.stroke();
    drawRoundedRect(ctx, -s * 0.68, -s * 0.64, s * 0.9, s * 1.28, s * 0.16);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    drawRoundedRect(ctx, -s * 0.56, -s * 0.48, s * 0.66, s * 0.88, s * 0.08);
    ctx.fillStyle = '#EFF6FF';
    ctx.fill();
    drawRoundedRect(ctx, -s * 0.2, -s * 0.5, s * 1.15, s * 0.68, s * 0.2);
    ctx.fillStyle = '#22C55E';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(s * 0.42)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₹!', s * 0.37, -s * 0.15);
    ctx.restore();
    return;
  }

  if (space.kind === 'market_news') {
    drawRoundedRect(ctx, -s * 1.15, -s * 0.85, s * 2.3, s * 1.7, s * 0.28);
    ctx.fillStyle = '#FFEDD5';
    ctx.fill();
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = Math.max(4, s * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, s * 0.46);
    ctx.lineTo(-s * 0.18, -s * 0.06);
    ctx.lineTo(s * 0.16, s * 0.2);
    ctx.lineTo(s * 0.68, -s * 0.42);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-s * 0.52, -s * 0.32, s * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = '#F97316';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(s * 0.38)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', -s * 0.52, -s * 0.3);
    ctx.restore();
    return;
  }

  ctx.restore();
}

function drawSpaceCell(
  ctx: CanvasRenderingContext2D,
  space: SpaceDef,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const pad = 8;
  const ix = x + pad;
  const iy = y + pad;
  const iw = w - pad * 2;
  const ih = h - pad * 2;
  const maxTextW = iw * 0.8;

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
    if (space.kind === 'payday') {
      ctx.fillStyle = '#F0FDF4';
      ctx.fillRect(ix + 4, iy + 4, iw - 8, ih - 8);
      const cx = x + w / 2;
      const cy = y + h * 0.4;
      drawPaydayCornerArt(ctx, cx, cy, Math.min(iw, ih) * 0.25);
      ctx.fillStyle = '#14532D';
      ctx.font = `900 ${Math.round(h * 0.118)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PAYDAY', cx, y + h * 0.76, maxTextW);
      ctx.fillStyle = '#15803D';
      ctx.font = `800 ${Math.round(h * 0.068)}px "JetBrains Mono", monospace`;
      ctx.fillText('COLLECT ₹2,000', cx, y + h * 0.87, maxTextW);
      return;
    }
    if (space.kind === 'audit') {
      drawJailCornerArt(ctx, ix, iy, iw, ih);
      return;
    }
    if (space.kind === 'cashback') {
      drawCasinoCornerArt(ctx, ix, iy, iw, ih);
      return;
    }
    if (space.kind === 'go_to_audit') {
      drawGoToJailCornerArt(ctx, ix, iy, iw, ih);
      return;
    }
  }

  // Colored header strip at top of tile (oriented inward toward board center)
  const barH = Math.round(ih * 0.22);
  if (space.kind === 'property') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 3, iy + 3, iw - 6, barH);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(ix + 3, iy + barH + 1, iw - 6, 2);
  } else if (space.kind === 'payment' || space.kind === 'courier') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 3, iy + 3, iw - 6, Math.round(barH * 0.56));
  } else if (space.kind === 'market_news' || space.kind === 'bank_statement' || space.kind === 'tax') {
    ctx.fillStyle = space.color;
    ctx.fillRect(ix + 3, iy + 3, iw - 6, Math.round(barH * 0.48));
  }

  const cx = x + w / 2;
  const badgeY = iy + ih * 0.44;
  const logoSize = Math.min(iw * 0.58, ih * 0.29);
  const logoMeta = BRAND_LOGO_URLS[space.index];
  const logoImg = getCachedBrandLogoImage(space.index);
  let drewLogo = false;

  if (space.kind === 'tax' || space.kind === 'bank_statement' || space.kind === 'market_news') {
    drawSpecialSmallTileArt(ctx, space, cx, badgeY, logoSize);
    drewLogo = true;
  } else if (logoImg && logoMeta) {
    try {
      const isWhiteBg = !logoMeta.bg || logoMeta.bg.toUpperCase() === '#FFFFFF';
      const boxW = Math.min(iw * 0.78, logoSize * 1.44);
      const boxH = logoSize * 0.94;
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

      const padFrac = isWhiteBg ? Math.min(logoMeta.pad ?? 0.06, 0.06) : Math.max(logoMeta.pad ?? 0.1, 0.1);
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
    const badgeR = Math.min(iw, ih) * 0.13;
    ctx.fillStyle = `${space.color}24`;
    drawRoundedRect(ctx, cx - badgeR * 1.15, badgeY - badgeR * 0.85, badgeR * 2.3, badgeR * 1.7, 10);
    ctx.fill();
    ctx.strokeStyle = `${space.color}99`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = space.color;
    ctx.font = `800 ${Math.round(ih * 0.11)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(space.monogram, cx, badgeY + 1, maxTextW);
  }

  // Brand name (wrapped cleanly & constrained inside tile padding)
  ctx.fillStyle = '#0F1319';
  const nameFont = space.shortName.length > 10 ? ih * 0.088 : ih * 0.102;
  ctx.font = `800 ${Math.round(nameFont)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  const words = space.shortName.split(' ');
  if (words.length >= 2 && space.shortName.length > 9) {
    ctx.fillText(words[0], cx, iy + ih * 0.655, maxTextW);
    ctx.fillText(words.slice(1).join(' '), cx, iy + ih * 0.742, maxTextW);
  } else {
    ctx.fillText(space.shortName, cx, iy + ih * 0.688, maxTextW);
  }

  // Price / fee footer in compact ₹
  ctx.textBaseline = 'middle';
  if (space.price > 0) {
    ctx.fillStyle = '#1F2530';
    ctx.font = `800 ${Math.round(ih * 0.098)}px "JetBrains Mono", monospace`;
    ctx.fillText(formatCompactINR(space.price), cx, iy + ih * 0.855, maxTextW);
  } else if (space.taxAmount) {
    ctx.fillStyle = '#991B1B';
    ctx.font = `800 ${Math.round(ih * 0.088)}px "JetBrains Mono", monospace`;
    ctx.fillText(`PAY ${formatCompactINR(space.taxAmount)}`, cx, iy + ih * 0.855, maxTextW);
  } else if (space.kind === 'market_news') {
    ctx.fillStyle = '#9A4D12';
    ctx.font = `800 ${Math.round(ih * 0.072)}px "DM Sans", sans-serif`;
    ctx.fillText('DRAW CARD', cx, iy + ih * 0.855, maxTextW);
  } else if (space.kind === 'bank_statement') {
    ctx.fillStyle = '#1D4ED8';
    ctx.font = `800 ${Math.round(ih * 0.072)}px "DM Sans", sans-serif`;
    ctx.fillText('OPEN SMS', cx, iy + ih * 0.855, maxTextW);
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

  // SMS Alert! deck mat (bottom-right diagonal)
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
  ctx.font = `800 ${Math.round(size * 0.028)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SMS ALERT! ₹', 0, -size * 0.014);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = `700 ${Math.round(size * 0.017)}px "DM Sans", sans-serif`;
  ctx.fillText('SURPRISE PING DECK', 0, size * 0.025);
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
  ctx.font = `900 ${Math.round(size * 0.074)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VIBEPOLY', 0, size * 0.004);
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
