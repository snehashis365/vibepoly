import * as THREE from 'three';
import type { UnoCard, UnoColor } from '../uno/types';

export const UNO_3D_COLOR_HEX: Record<UnoColor, string> = {
  red: '#e53935',
  yellow: '#f6c416',
  green: '#2b9d4c',
  blue: '#1c76d2',
};

const CARD_W = 256;
const CARD_H = 384;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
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

function drawSkipSymbol(ctx: CanvasRenderingContext2D, r: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.28;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  const d = r * 0.52;
  ctx.moveTo(-d, d);
  ctx.lineTo(d, -d);
  ctx.stroke();
}

function drawReverseSymbol(ctx: CanvasRenderingContext2D, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.16;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Top arrow pointing right
  ctx.beginPath();
  ctx.moveTo(-r * 0.58, -r * 0.22);
  ctx.lineTo(r * 0.34, -r * 0.22);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(r * 0.16, -r * 0.52);
  ctx.lineTo(r * 0.62, -r * 0.22);
  ctx.lineTo(r * 0.16, r * 0.08);
  ctx.closePath();
  ctx.fill();

  // Bottom arrow pointing left
  ctx.beginPath();
  ctx.moveTo(r * 0.58, r * 0.22);
  ctx.lineTo(-r * 0.34, r * 0.22);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.16, r * 0.52);
  ctx.lineTo(-r * 0.62, r * 0.22);
  ctx.lineTo(-r * 0.16, -r * 0.08);
  ctx.closePath();
  ctx.fill();
}

function getCornerLabel(card: UnoCard): string {
  if (card.kind === 'number') return String(card.value ?? 0);
  if (card.kind === 'skip') return '⊘';
  if (card.kind === 'reverse') return '⇄';
  if (card.kind === 'draw2') return '+2';
  if (card.kind === 'wild') return 'W';
  return '+4';
}

function getCardKey(card: UnoCard): string {
  return card.kind === 'number' ? `n-${card.color}-${card.value ?? 0}` : `${card.color}-${card.kind}`;
}

export class UnoTextureCache {
  private faceCache = new Map<string, THREE.CanvasTexture>();
  private backTex: THREE.CanvasTexture | null = null;
  private feltTex: THREE.CanvasTexture | null = null;
  private ringArrowTex: THREE.CanvasTexture | null = null;
  private nameplates = new Map<string, THREE.CanvasTexture>();

  getCardFace(card: UnoCard): THREE.CanvasTexture {
    const key = getCardKey(card);
    const existing = this.faceCache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d')!;

    // White card border
    drawRoundedRect(ctx, 0, 0, CARD_W, CARD_H, 26);
    ctx.fillStyle = '#f8f9fb';
    ctx.fill();

    // Inner colored panel
    const pad = 16;
    const isWild = card.color === 'wild';
    const bgHex = isWild ? '#181b21' : UNO_3D_COLOR_HEX[card.color as UnoColor];

    ctx.save();
    drawRoundedRect(ctx, pad, pad, CARD_W - pad * 2, CARD_H - pad * 2, 18);
    ctx.clip();

    // Subtle glossy vertical gradient
    const grad = ctx.createLinearGradient(0, pad, 0, CARD_H - pad);
    grad.addColorStop(0, bgHex);
    grad.addColorStop(1, isWild ? '#0f1115' : bgHex);
    ctx.fillStyle = grad;
    ctx.fillRect(pad, pad, CARD_W - pad * 2, CARD_H - pad * 2);

    // Subtle diagonal sheen
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(CARD_W * 0.72, 0);
    ctx.lineTo(CARD_W * 0.25, CARD_H);
    ctx.lineTo(0, CARD_H);
    ctx.closePath();
    ctx.fill();

    // Tilted inner oval
    ctx.save();
    ctx.translate(CARD_W / 2, CARD_H / 2);
    ctx.rotate(-0.36);

    if (isWild) {
      // White outer rim
      ctx.beginPath();
      ctx.ellipse(0, 0, 92, 134, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // 4-quadrant wild oval
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 84, 126, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = UNO_3D_COLOR_HEX.red;
      ctx.fillRect(-100, -140, 100, 140);
      ctx.fillStyle = UNO_3D_COLOR_HEX.blue;
      ctx.fillRect(0, -140, 100, 140);
      ctx.fillStyle = UNO_3D_COLOR_HEX.yellow;
      ctx.fillRect(-100, 0, 100, 140);
      ctx.fillStyle = UNO_3D_COLOR_HEX.green;
      ctx.fillRect(0, 0, 100, 140);
      ctx.restore();

      if (card.kind === 'wild4') {
        ctx.rotate(0.36);
        ctx.font = '900 102px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText('+4', 0, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('+4', 0, 4);
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(0, 0, 90, 134, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Inner shadow line
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.rotate(0.36);
      if (card.kind === 'number') {
        ctx.font = '900 142px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillText(String(card.value ?? 0), 5, 10);
        ctx.fillStyle = bgHex;
        ctx.fillText(String(card.value ?? 0), 0, 4);
      } else if (card.kind === 'skip') {
        drawSkipSymbol(ctx, 64, bgHex);
      } else if (card.kind === 'reverse') {
        drawReverseSymbol(ctx, 62, bgHex);
      } else if (card.kind === 'draw2') {
        ctx.font = '900 110px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillText('+2', 4, 8);
        ctx.fillStyle = bgHex;
        ctx.fillText('+2', 0, 2);
      }
    }
    ctx.restore();

    // Corner indices
    const corner = getCornerLabel(card);
    ctx.font = '900 40px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(corner, 29, 27);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(corner, 27, 25);

    ctx.save();
    ctx.translate(CARD_W, CARD_H);
    ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(corner, 29, 27);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(corner, 27, 25);
    ctx.restore();

    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.faceCache.set(key, tex);
    return tex;
  }

  getCardBack(): THREE.CanvasTexture {
    if (this.backTex) return this.backTex;

    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d')!;

    drawRoundedRect(ctx, 0, 0, CARD_W, CARD_H, 26);
    ctx.fillStyle = '#f8f9fb';
    ctx.fill();

    const pad = 16;
    drawRoundedRect(ctx, pad, pad, CARD_W - pad * 2, CARD_H - pad * 2, 18);
    ctx.fillStyle = '#171a20';
    ctx.fill();

    // Red tilted oval
    ctx.save();
    ctx.translate(CARD_W / 2, CARD_H / 2);
    ctx.rotate(-0.36);
    ctx.beginPath();
    ctx.ellipse(0, 0, 92, 134, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#e53935';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Bold italic yellow UNO wordmark
    ctx.rotate(0.18);
    ctx.font = 'italic 900 84px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#111318';
    ctx.strokeText('UNO', 3, 5);
    ctx.fillStyle = '#f6c416';
    ctx.fillText('UNO', 0, 2);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.backTex = tex;
    return tex;
  }

  getTableFelt(): THREE.CanvasTexture {
    if (this.feltTex) return this.feltTex;

    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(size / 2, size / 2, 30, size / 2, size / 2, size / 2);
    grad.addColorStop(0, '#293242');
    grad.addColorStop(0.65, '#1b222e');
    grad.addColorStop(1, '#12161e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle fabric grain
    for (let i = 0; i < 4500; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const alpha = Math.random() * 0.04;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.feltTex = tex;
    return tex;
  }

  getDirectionRingTexture(): THREE.CanvasTexture {
    if (this.ringArrowTex) return this.ringArrowTex;
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const r = 210;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';

    // Two curved CW arrows along the circle
    for (const startAngle of [0.25, Math.PI + 0.25]) {
      const endAngle = startAngle + Math.PI * 0.62;
      ctx.beginPath();
      ctx.arc(cx, cy, r, startAngle, endAngle);
      ctx.stroke();

      const ax = cx + Math.cos(endAngle) * r;
      const ay = cy + Math.sin(endAngle) * r;
      const tangent = endAngle + Math.PI / 2;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(tangent);
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(-14, -15);
      ctx.lineTo(-14, 15);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ringArrowTex = tex;
    return tex;
  }

  getNameplate(
    name: string,
    handCount: number,
    accentHex: string,
    isActive: boolean,
    unoState: 'none' | 'uno' | 'catch',
    scoreText: string,
    isBot: boolean
  ): THREE.CanvasTexture {
    const key = `${name}|${handCount}|${accentHex}|${isActive}|${unoState}|${scoreText}|${isBot}`;
    const cached = this.nameplates.get(key);
    if (cached) return cached;

    if (this.nameplates.size > 48) {
      for (const t of this.nameplates.values()) t.dispose();
      this.nameplates.clear();
    }

    const w = 320;
    const h = 92;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    drawRoundedRect(ctx, 8, 12, w - 16, h - 20, 24);
    ctx.fillStyle = isActive ? 'rgba(34, 41, 54, 0.96)' : 'rgba(19, 23, 30, 0.90)';
    ctx.fill();
    ctx.lineWidth = isActive ? 4.5 : 2.5;
    ctx.strokeStyle =
      unoState === 'catch' ? '#f43f5e' : isActive ? '#f6c416' : 'rgba(255,255,255,0.22)';
    ctx.stroke();

    // Avatar dot
    ctx.beginPath();
    ctx.arc(46, 48, 22, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
    ctx.strokeStyle = isActive ? '#f6c416' : 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name.slice(0, 2).toUpperCase(), 46, 49);

    // Player name
    ctx.textAlign = 'left';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    const display = (isBot ? `${name} · BOT` : name).slice(0, 14);
    ctx.fillText(display, 80, 38);

    // Count + optional score
    ctx.font = '700 18px "DM Sans", system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    const sub = `${handCount} card${handCount === 1 ? '' : 's'}${scoreText ? ` · ${scoreText}` : ''}`;
    ctx.fillText(sub, 80, 62);

    // UNO / Catch badge
    if (unoState !== 'none') {
      drawRoundedRect(ctx, w - 92, 2, 78, 28, 14);
      ctx.fillStyle = unoState === 'catch' ? '#f43f5e' : '#f6c416';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.font = '900 14px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = unoState === 'catch' ? '#ffffff' : '#111318';
      ctx.fillText(unoState === 'catch' ? 'CATCH!' : 'UNO!', w - 53, 17);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.nameplates.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.faceCache.values()) t.dispose();
    this.faceCache.clear();
    this.backTex?.dispose();
    this.feltTex?.dispose();
    this.ringArrowTex?.dispose();
    for (const t of this.nameplates.values()) t.dispose();
    this.nameplates.clear();
  }
}
