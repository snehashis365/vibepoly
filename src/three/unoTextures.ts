import * as THREE from 'three';
import type { UnoCard, UnoColor } from '../uno/types';

// Ultra-vibrant official UNO cardstock pigments (unlit MeshBasicMaterial renders exact RGB)
export const UNO_3D_COLOR_HEX: Record<UnoColor, string> = {
  red: '#e81123',
  yellow: '#ffcb05',
  green: '#00a651',
  blue: '#0072ce',
};

export const UNO_3D_COLOR_DEEP: Record<UnoColor, string> = {
  red: '#c20a19',
  yellow: '#e6a800',
  green: '#00823f',
  blue: '#00529b',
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
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  ctx.arc(4, 7, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.28;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  const d = r * 0.51;
  ctx.moveTo(-d, d);
  ctx.lineTo(d, -d);
  ctx.stroke();
}

function drawReverseSymbol(ctx: CanvasRenderingContext2D, r: number, color: string): void {
  const drawArrows = (ox: number, oy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = r * 0.17;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(-r * 0.58 + ox, -r * 0.24 + oy);
    ctx.lineTo(r * 0.3 + ox, -r * 0.24 + oy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.14 + ox, -r * 0.54 + oy);
    ctx.lineTo(r * 0.62 + ox, -r * 0.24 + oy);
    ctx.lineTo(r * 0.14 + ox, r * 0.06 + oy);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(r * 0.58 + ox, r * 0.24 + oy);
    ctx.lineTo(-r * 0.3 + ox, r * 0.24 + oy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.14 + ox, r * 0.54 + oy);
    ctx.lineTo(-r * 0.62 + ox, r * 0.24 + oy);
    ctx.lineTo(-r * 0.14 + ox, -r * 0.06 + oy);
    ctx.closePath();
    ctx.fill();
  };

  drawArrows(4, 7, 'rgba(0,0,0,0.18)');
  drawArrows(0, 0, color);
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

function configureColorTex(canvas: HTMLCanvasElement, anisotropy = 4): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export class UnoTextureCache {
  private faceCache = new Map<string, THREE.CanvasTexture>();
  private backTex: THREE.CanvasTexture | null = null;
  private feltTex: THREE.CanvasTexture | null = null;
  private woodTex: THREE.CanvasTexture | null = null;
  private roomBackdropTex: THREE.CanvasTexture | null = null;
  private arrowCwTex: THREE.CanvasTexture | null = null;
  private arrowCcwTex: THREE.CanvasTexture | null = null;
  private skipBurstTex: THREE.CanvasTexture | null = null;
  private vfxBadgeCache = new Map<string, THREE.CanvasTexture>();
  private avatarImages = new Map<string, HTMLImageElement | 'loading' | 'error'>();
  private nameplates = new Map<string, THREE.CanvasTexture>();
  private onAvatarLoaded?: () => void;

  setAvatarLoadCallback(cb: () => void): void {
    this.onAvatarLoaded = cb;
  }

  getCardFace(card: UnoCard): THREE.CanvasTexture {
    const key = getCardKey(card);
    const existing = this.faceCache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d')!;

    // Transparent canvas so rounded corners are crisp with ZERO rectangular bleed
    ctx.clearRect(0, 0, CARD_W, CARD_H);

    // Crisp white outer border with rounded corners
    drawRoundedRect(ctx, 2, 2, CARD_W - 4, CARD_H - 4, 30);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner richly saturated panel
    const pad = 16;
    const isWild = card.color === 'wild';
    const bgHex = isWild ? '#14171f' : UNO_3D_COLOR_HEX[card.color as UnoColor];
    const deepHex = isWild ? '#08090d' : UNO_3D_COLOR_DEEP[card.color as UnoColor];

    ctx.save();
    drawRoundedRect(ctx, pad, pad, CARD_W - pad * 2, CARD_H - pad * 2, 18);
    ctx.clip();

    const grad = ctx.createRadialGradient(
      CARD_W * 0.42,
      CARD_H * 0.34,
      10,
      CARD_W * 0.5,
      CARD_H * 0.52,
      CARD_H * 0.65
    );
    grad.addColorStop(0, bgHex);
    grad.addColorStop(1, deepHex);
    ctx.fillStyle = grad;
    ctx.fillRect(pad, pad, CARD_W - pad * 2, CARD_H - pad * 2);

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(CARD_W * 0.8, 0);
    ctx.lineTo(CARD_W * 0.2, CARD_H * 0.65);
    ctx.lineTo(0, CARD_H * 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(CARD_W / 2, CARD_H / 2);
    ctx.rotate(-0.36);

    if (isWild) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 94, 138, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 85, 129, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = UNO_3D_COLOR_HEX.red;
      ctx.fillRect(-105, -145, 105, 145);
      ctx.fillStyle = UNO_3D_COLOR_HEX.blue;
      ctx.fillRect(0, -145, 105, 145);
      ctx.fillStyle = UNO_3D_COLOR_HEX.yellow;
      ctx.fillRect(-105, 0, 105, 145);
      ctx.fillStyle = UNO_3D_COLOR_HEX.green;
      ctx.fillRect(0, 0, 105, 145);
      ctx.restore();

      if (card.kind === 'wild4') {
        ctx.rotate(0.36);
        ctx.font = '900 108px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 12;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText('+4', 0, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('+4', 0, 5);
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(0, 0, 92, 136, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.rotate(0.36);
      const glyphColor = card.color === 'yellow' ? '#d99a00' : bgHex;
      if (card.kind === 'number') {
        ctx.font = '900 148px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.strokeText(String(card.value ?? 0), 4, 8);
        ctx.fillStyle = glyphColor;
        ctx.fillText(String(card.value ?? 0), 0, 4);
      } else if (card.kind === 'skip') {
        drawSkipSymbol(ctx, 64, glyphColor);
      } else if (card.kind === 'reverse') {
        drawReverseSymbol(ctx, 62, glyphColor);
      } else if (card.kind === 'draw2') {
        ctx.font = '900 112px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.18)';
        ctx.strokeText('+2', 4, 7);
        ctx.fillStyle = glyphColor;
        ctx.fillText('+2', 0, 2);
      }
    }
    ctx.restore();

    const corner = getCornerLabel(card);
    const drawCorner = () => {
      ctx.font = '900 42px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.52)';
      ctx.strokeText(corner, 26, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(corner, 26, 24);
    };
    drawCorner();
    ctx.save();
    ctx.translate(CARD_W, CARD_H);
    ctx.rotate(Math.PI);
    drawCorner();
    ctx.restore();

    ctx.restore();

    const tex = configureColorTex(canvas, 8);
    this.faceCache.set(key, tex);
    return tex;
  }

  getCardBack(): THREE.CanvasTexture {
    if (this.backTex) return this.backTex;

    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, CARD_W, CARD_H);

    drawRoundedRect(ctx, 2, 2, CARD_W - 4, CARD_H - 4, 30);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const pad = 16;
    drawRoundedRect(ctx, pad, pad, CARD_W - pad * 2, CARD_H - pad * 2, 18);
    const bgGrad = ctx.createRadialGradient(
      CARD_W / 2,
      CARD_H / 2,
      15,
      CARD_W / 2,
      CARD_H / 2,
      CARD_H * 0.65
    );
    bgGrad.addColorStop(0, '#222630');
    bgGrad.addColorStop(1, '#0d0f14');
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.save();
    ctx.translate(CARD_W / 2, CARD_H / 2);
    ctx.rotate(-0.36);
    ctx.beginPath();
    ctx.ellipse(0, 0, 94, 138, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f0232b';
    ctx.fill();
    ctx.strokeStyle = '#ffd200';
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.rotate(0.2);
    ctx.font = 'italic 900 88px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 13;
    ctx.strokeStyle = '#111318';
    ctx.strokeText('UNO', 4, 6);
    ctx.fillStyle = '#ffd200';
    ctx.fillText('UNO', 0, 2);
    ctx.restore();

    this.backTex = configureColorTex(canvas, 8);
    return this.backTex;
  }

  getTableFelt(): THREE.CanvasTexture {
    if (this.feltTex) return this.feltTex;

    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size / 2);
    grad.addColorStop(0, '#1f6470');
    grad.addColorStop(0.45, '#134352');
    grad.addColorStop(0.82, '#0d293a');
    grad.addColorStop(1, '#081b27');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255, 214, 120, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.29, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const alpha = Math.random() * 0.045;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(x, y, 2, 2);
    }

    this.feltTex = configureColorTex(canvas, 8);
    return this.feltTex;
  }

  getWalnutWood(): THREE.CanvasTexture {
    if (this.woodTex) return this.woodTex;

    const w = 512;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#5a351e';
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 160; i++) {
      const y = (i / 160) * h;
      const shade = i % 3 === 0 ? 'rgba(32,16,8,0.36)' : 'rgba(130,82,46,0.22)';
      ctx.strokeStyle = shade;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.02 + i * 0.4) * 3.5);
      }
      ctx.stroke();
    }

    const tex = configureColorTex(canvas, 4);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 1);
    this.woodTex = tex;
    return tex;
  }

  getRoomBackdrop(): THREE.CanvasTexture {
    if (this.roomBackdropTex) return this.roomBackdropTex;

    const w = 512;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1e2c4a');
    grad.addColorStop(0.36, '#2b3358');
    grad.addColorStop(0.54, '#5a374c');
    grad.addColorStop(0.7, '#302537');
    grad.addColorStop(1, '#12131a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const glows = [
      { x: 90, y: 262, r: 95, c: 'rgba(255, 198, 112, 0.28)' },
      { x: 256, y: 240, r: 130, c: 'rgba(255, 150, 95, 0.24)' },
      { x: 422, y: 268, r: 95, c: 'rgba(110, 205, 255, 0.22)' },
    ];
    for (const g of glows) {
      const rg = ctx.createRadialGradient(g.x, g.y, 4, g.x, g.y, g.r);
      rg.addColorStop(0, g.c);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }

    this.roomBackdropTex = configureColorTex(canvas, 2);
    return this.roomBackdropTex;
  }

  getDirectionArrowTexture(direction: 1 | -1): THREE.CanvasTexture {
    if (direction === 1 && this.arrowCwTex) return this.arrowCwTex;
    if (direction === -1 && this.arrowCcwTex) return this.arrowCcwTex;

    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const r = 415;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,255,255,0.75)';
    ctx.shadowBlur = 22;

    const arcCount = 3;
    for (let i = 0; i < arcCount; i++) {
      const base = (i * Math.PI * 2) / arcCount;
      const start = base + 0.24;
      const end = base + (Math.PI * 2) / arcCount - 0.36;
      ctx.lineWidth = 34;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, end);
      ctx.stroke();

      const headAngle = direction === 1 ? end : start;
      const ax = cx + Math.cos(headAngle) * r;
      const ay = cy + Math.sin(headAngle) * r;
      const tangent = headAngle + (direction === 1 ? Math.PI / 2 : -Math.PI / 2);

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(tangent);
      ctx.beginPath();
      ctx.moveTo(64, 0);
      ctx.lineTo(-28, -46);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-28, 46);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const tex = configureColorTex(canvas, 4);
    if (direction === 1) this.arrowCwTex = tex;
    else this.arrowCcwTex = tex;
    return tex;
  }

  getSkipBurstTexture(): THREE.CanvasTexture {
    if (this.skipBurstTex) return this.skipBurstTex;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.strokeStyle = '#ff3b45';
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 92, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(size / 2 - 64, size / 2 + 64);
    ctx.lineTo(size / 2 + 64, size / 2 - 64);
    ctx.stroke();

    this.skipBurstTex = configureColorTex(canvas, 4);
    return this.skipBurstTex;
  }

  getVfxBadge(
    label: string,
    bgHex: string,
    textHex = '#ffffff',
    borderHex = '#ffffff'
  ): THREE.CanvasTexture {
    const key = `${label}|${bgHex}|${textHex}|${borderHex}`;
    const cached = this.vfxBadgeCache.get(key);
    if (cached) return cached;

    const w = 256;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    ctx.shadowColor = bgHex;
    ctx.shadowBlur = 20;
    drawRoundedRect(ctx, 20, 22, w - 40, h - 44, 42);
    ctx.fillStyle = bgHex;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.lineWidth = 8;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.font = 'italic 900 54px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(label, w / 2, h / 2 + 2);
    ctx.fillStyle = textHex;
    ctx.fillText(label, w / 2, h / 2 + 2);

    const tex = configureColorTex(canvas, 4);
    this.vfxBadgeCache.set(key, tex);
    return tex;
  }

  getNameplate(
    name: string,
    handCount: number,
    accentHex: string,
    isActive: boolean,
    unoState: 'none' | 'uno' | 'catch',
    scoreText: string,
    isBot: boolean,
    avatarDataUrl?: string | null
  ): THREE.CanvasTexture {
    const avatarReady =
      avatarDataUrl && this.avatarImages.get(avatarDataUrl) instanceof HTMLImageElement;
    const key = `${name}|${handCount}|${accentHex}|${isActive}|${unoState}|${scoreText}|${isBot}|${avatarReady ? avatarDataUrl!.slice(-18) : 'no'}`;
    const cached = this.nameplates.get(key);
    if (cached) return cached;

    if (avatarDataUrl && !this.avatarImages.has(avatarDataUrl)) {
      this.avatarImages.set(avatarDataUrl, 'loading');
      const img = new Image();
      img.onload = () => {
        this.avatarImages.set(avatarDataUrl, img);
        this.onAvatarLoaded?.();
      };
      img.onerror = () => {
        this.avatarImages.set(avatarDataUrl, 'error');
      };
      img.src = avatarDataUrl;
    }

    if (this.nameplates.size > 48) {
      for (const t of this.nameplates.values()) t.dispose();
      this.nameplates.clear();
    }

    const w = 340;
    const h = 98;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    drawRoundedRect(ctx, 8, 16, w - 16, h - 22, 26);
    ctx.fillStyle = isActive ? 'rgba(28, 36, 52, 0.96)' : 'rgba(14, 19, 28, 0.9)';
    ctx.fill();
    ctx.lineWidth = isActive ? 5 : 2.5;
    ctx.strokeStyle =
      unoState === 'catch' ? '#ff3b45' : isActive ? '#ffd200' : 'rgba(255,255,255,0.24)';
    ctx.stroke();

    // Circular avatar (uses shared VibePoly profile picture when available!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(48, 54, 24, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
    const imgEntry = avatarDataUrl ? this.avatarImages.get(avatarDataUrl) : undefined;
    if (imgEntry instanceof HTMLImageElement) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(imgEntry, 24, 30, 48, 48);
      ctx.restore();
    } else {
      ctx.font = '900 19px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(name.slice(0, 2).toUpperCase(), 48, 55);
    }
    ctx.beginPath();
    ctx.arc(48, 54, 24, 0, Math.PI * 2);
    ctx.strokeStyle = isActive ? '#ffd200' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    const display = (isBot ? name.replace(/\s*bot$/i, '') : name).slice(0, 14);
    ctx.fillText(display, 84, 43);

    if (isBot) {
      const textW = ctx.measureText(display).width;
      const bx = Math.min(w - 66, 94 + textW);
      drawRoundedRect(ctx, bx, 31, 44, 22, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.font = '800 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText('BOT', bx + 22, 43);
      ctx.textAlign = 'left';
    }

    ctx.font = '700 19px "DM Sans", system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    const sub = `${handCount} card${handCount === 1 ? '' : 's'}${scoreText ? ` · ${scoreText}` : ''}`;
    ctx.fillText(sub, 84, 68);

    if (unoState !== 'none') {
      drawRoundedRect(ctx, w - 100, 2, 86, 30, 15);
      ctx.fillStyle = unoState === 'catch' ? '#ff3b45' : '#ffd200';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.font = '900 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = unoState === 'catch' ? '#ffffff' : '#111318';
      ctx.fillText(unoState === 'catch' ? 'CATCH!' : 'UNO!', w - 57, 18);
    }

    const tex = configureColorTex(canvas, 4);
    this.nameplates.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.faceCache.values()) t.dispose();
    this.faceCache.clear();
    this.backTex?.dispose();
    this.feltTex?.dispose();
    this.woodTex?.dispose();
    this.roomBackdropTex?.dispose();
    this.arrowCwTex?.dispose();
    this.arrowCcwTex?.dispose();
    this.skipBurstTex?.dispose();
    for (const t of this.vfxBadgeCache.values()) t.dispose();
    this.vfxBadgeCache.clear();
    this.avatarImages.clear();
    for (const t of this.nameplates.values()) t.dispose();
    this.nameplates.clear();
  }
}
