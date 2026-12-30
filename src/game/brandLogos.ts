/**
 * Pure Canvas2D procedural brand emblems for all 28 commercial real-world brands.
 * Zero external CDN calls, zero CORS taint on Three.js CanvasTextures, crisp offline rendering.
 */

function rr(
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

/**
 * Draws an iconic geometric emblem for any brand space index centered at (cx, cy) within size × size.
 * Returns true if a bespoke logo was drawn, false to fall back to standard monogram/icon.
 */
export function drawBrandEmblemOnCanvas(
  ctx: CanvasRenderingContext2D,
  spaceIndex: number,
  cx: number,
  cy: number,
  size: number
): boolean {
  const s = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);

  switch (spaceIndex) {
    case 1: {
      // Walmart: blue badge + 6-ray golden spark
      rr(ctx, -s, -s * 0.88, s * 2, s * 1.76, s * 0.34);
      ctx.fillStyle = '#0071CE';
      ctx.fill();
      ctx.strokeStyle = '#FFC220';
      ctx.lineWidth = s * 0.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s * 0.26, Math.sin(a) * s * 0.26);
        ctx.lineTo(Math.cos(a) * s * 0.62, Math.sin(a) * s * 0.62);
        ctx.stroke();
      }
      ctx.restore();
      return true;
    }

    case 3: {
      // Costco: red italic bar + blue twin bars
      rr(ctx, -s * 1.05, -s * 0.8, s * 2.1, s * 1.6, s * 0.24);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.stroke();
      ctx.fillStyle = '#E31837';
      ctx.font = `italic 900 ${Math.round(s * 0.62)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('COSTCO', 0, -s * 0.14);
      ctx.fillStyle = '#005DAA';
      ctx.fillRect(-s * 0.8, s * 0.24, s * 1.6, s * 0.14);
      ctx.fillRect(-s * 0.8, s * 0.44, s * 1.6, s * 0.12);
      ctx.restore();
      return true;
    }

    case 5: {
      // Visa: crisp navy italic wordmark with gold corner slash
      rr(ctx, -s * 1.08, -s * 0.72, s * 2.16, s * 1.44, s * 0.24);
      ctx.fillStyle = '#1A1F71';
      ctx.fill();
      ctx.fillStyle = '#F7B600';
      ctx.beginPath();
      ctx.moveTo(-s * 0.9, -s * 0.56);
      ctx.lineTo(-s * 0.42, -s * 0.56);
      ctx.lineTo(-s * 0.6, -s * 0.24);
      ctx.lineTo(-s * 0.9, -s * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `italic 900 ${Math.round(s * 0.86)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VISA', s * 0.04, s * 0.08);
      ctx.restore();
      return true;
    }

    case 6: {
      // Zara: high-contrast editorial serif wordmark
      rr(ctx, -s * 1.08, -s * 0.72, s * 2.16, s * 1.44, s * 0.2);
      ctx.fillStyle = '#111111';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(s * 0.78)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ZARA', 0, s * 0.04);
      ctx.restore();
      return true;
    }

    case 8: {
      // Adidas: iconic 3 ascending diagonal mountain stripes
      rr(ctx, -s * 1.02, -s * 0.84, s * 2.04, s * 1.68, s * 0.26);
      ctx.fillStyle = '#111111';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      const bars: Array<[number, number]> = [
        [-s * 0.54, s * 0.46],
        [-s * 0.14, s * 0.76],
        [s * 0.26, s * 1.06],
      ];
      for (const [bx, bh] of bars) {
        ctx.save();
        ctx.translate(bx, s * 0.54);
        ctx.rotate(-0.46);
        ctx.fillRect(0, -bh, s * 0.27, bh);
        ctx.restore();
      }
      ctx.restore();
      return true;
    }

    case 9: {
      // Nike: iconic sweeping swoosh
      rr(ctx, -s * 1.05, -s * 0.78, s * 2.1, s * 1.56, s * 0.26);
      ctx.fillStyle = '#111111';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(-s * 0.68, -s * 0.02);
      ctx.quadraticCurveTo(-s * 0.82, s * 0.56, -s * 0.18, s * 0.42);
      ctx.lineTo(s * 0.82, -s * 0.34);
      ctx.lineTo(-s * 0.22, s * 0.12);
      ctx.quadraticCurveTo(-s * 0.54, s * 0.2, -s * 0.56, -s * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 11: {
      // KFC: signature red/white vertical stripes bucket badge
      rr(ctx, -s * 1.0, -s * 0.86, s * 2.0, s * 1.72, s * 0.28);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#C8102E';
      ctx.lineWidth = Math.max(2, s * 0.08);
      ctx.stroke();
      ctx.fillStyle = '#E4002B';
      ctx.fillRect(-s * 0.78, -s * 0.76, s * 0.3, s * 1.52);
      ctx.fillRect(s * 0.48, -s * 0.76, s * 0.3, s * 1.52);
      ctx.fillStyle = '#111111';
      ctx.font = `italic 900 ${Math.round(s * 0.62)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('KFC', 0, s * 0.06);
      ctx.restore();
      return true;
    }

    case 12: {
      // FedEx: purple + orange wordmark badge
      rr(ctx, -s * 1.08, -s * 0.74, s * 2.16, s * 1.48, s * 0.22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.stroke();
      ctx.font = `900 ${Math.round(s * 0.64)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#4D148C';
      ctx.fillText('Fed', s * 0.14, s * 0.05);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FF6600';
      ctx.fillText('Ex', s * 0.13, s * 0.05);
      ctx.restore();
      return true;
    }

    case 13: {
      // McDonald's: iconic golden arches on crimson red
      rr(ctx, -s * 1.02, -s * 0.86, s * 2.04, s * 1.72, s * 0.28);
      ctx.fillStyle = '#DA291C';
      ctx.fill();
      ctx.strokeStyle = '#FFC72C';
      ctx.lineWidth = s * 0.22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.56, s * 0.52);
      ctx.bezierCurveTo(-s * 0.56, -s * 0.58, -s * 0.08, -s * 0.58, -s * 0.02, s * 0.34);
      ctx.bezierCurveTo(s * 0.04, -s * 0.58, s * 0.56, -s * 0.58, s * 0.56, s * 0.52);
      ctx.stroke();
      ctx.restore();
      return true;
    }

    case 14: {
      // Starbucks: emerald circular emblem with white crown star
      ctx.fillStyle = '#00704A';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      // Stylized crown + star inside
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(-s * 0.34, s * 0.24);
      ctx.lineTo(-s * 0.28, -s * 0.22);
      ctx.lineTo(-s * 0.1, s * 0.0);
      ctx.lineTo(0, -s * 0.36);
      ctx.lineTo(s * 0.1, s * 0.0);
      ctx.lineTo(s * 0.28, -s * 0.22);
      ctx.lineTo(s * 0.34, s * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-s * 0.32, s * 0.3, s * 0.64, s * 0.12);
      ctx.restore();
      return true;
    }

    case 15: {
      // Mastercard: overlapping red & amber circles
      rr(ctx, -s * 1.08, -s * 0.78, s * 2.16, s * 1.56, s * 0.24);
      ctx.fillStyle = '#181B22';
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#EB001B';
      ctx.beginPath();
      ctx.arc(-s * 0.3, 0, s * 0.56, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F79E1B';
      ctx.beginPath();
      ctx.arc(s * 0.3, 0, s * 0.56, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FF5F00';
      ctx.beginPath();
      ctx.arc(-s * 0.3, 0, s * 0.56, -0.96, 0.96);
      ctx.arc(s * 0.3, 0, s * 0.56, Math.PI - 0.96, Math.PI + 0.96);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.restore();
      return true;
    }

    case 16: {
      // TikTok: black badge + cyan/pink offset musical note
      rr(ctx, -s * 0.96, -s * 0.88, s * 1.92, s * 1.76, s * 0.32);
      ctx.fillStyle = '#09090B';
      ctx.fill();
      const drawNote = (ox: number, oy: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(-s * 0.12 + ox, s * 0.3 + oy, s * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(s * 0.04 + ox, -s * 0.5 + oy, s * 0.18, s * 0.8);
        ctx.beginPath();
        ctx.moveTo(s * 0.12 + ox, -s * 0.5 + oy);
        ctx.quadraticCurveTo(s * 0.54 + ox, -s * 0.38 + oy, s * 0.48 + ox, -s * 0.08 + oy);
        ctx.lineTo(s * 0.32 + ox, -s * 0.12 + oy);
        ctx.quadraticCurveTo(s * 0.3 + ox, -s * 0.28 + oy, s * 0.12 + ox, -s * 0.32 + oy);
        ctx.closePath();
        ctx.fill();
      };
      drawNote(-s * 0.08, -s * 0.05, '#25F4EE');
      drawNote(s * 0.08, s * 0.05, '#FE2C55');
      drawNote(0, 0, '#FFFFFF');
      ctx.restore();
      return true;
    }

    case 18: {
      // Instagram: signature gradient rounded square + white camera outline
      const grad = ctx.createLinearGradient(-s, s, s, -s);
      grad.addColorStop(0, '#FEDA75');
      grad.addColorStop(0.32, '#FA7E1E');
      grad.addColorStop(0.62, '#D62976');
      grad.addColorStop(0.85, '#962FBF');
      grad.addColorStop(1, '#4F5BD5');
      rr(ctx, -s * 0.9, -s * 0.9, s * 1.8, s * 1.8, s * 0.44);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = s * 0.14;
      rr(ctx, -s * 0.56, -s * 0.56, s * 1.12, s * 1.12, s * 0.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(s * 0.32, -s * 0.32, s * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 19: {
      // YouTube: red rounded rectangle + white play triangle
      rr(ctx, -s * 1.06, -s * 0.72, s * 2.12, s * 1.44, s * 0.36);
      ctx.fillStyle = '#FF0000';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(-s * 0.24, -s * 0.34);
      ctx.lineTo(s * 0.36, 0);
      ctx.lineTo(-s * 0.24, s * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 21: {
      // Delta: split red & crimson widget triangle on deep navy
      rr(ctx, -s * 1.02, -s * 0.84, s * 2.04, s * 1.68, s * 0.24);
      ctx.fillStyle = '#003A70';
      ctx.fill();
      ctx.fillStyle = '#E01933';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.62);
      ctx.lineTo(-s * 0.64, s * 0.5);
      ctx.lineTo(0, s * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#991933';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.62);
      ctx.lineTo(s * 0.64, s * 0.5);
      ctx.lineTo(0, s * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(0, s * 0.3);
      ctx.lineTo(-s * 0.66, s * 0.56);
      ctx.lineTo(s * 0.66, s * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 23: {
      // Singapore Airlines: golden stylized bird on deep royal blue
      rr(ctx, -s * 1.02, -s * 0.84, s * 2.04, s * 1.68, s * 0.24);
      ctx.fillStyle = '#00266B';
      ctx.fill();
      ctx.fillStyle = '#F6B221';
      ctx.beginPath();
      ctx.moveTo(-s * 0.56, s * 0.42);
      ctx.quadraticCurveTo(-s * 0.14, -s * 0.04, s * 0.56, -s * 0.5);
      ctx.quadraticCurveTo(s * 0.2, s * 0.08, s * 0.08, s * 0.5);
      ctx.lineTo(-s * 0.12, s * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 24: {
      // Emirates: crimson crest + golden serif monogram
      rr(ctx, -s * 1.02, -s * 0.84, s * 2.04, s * 1.68, s * 0.24);
      ctx.fillStyle = '#D71920';
      ctx.fill();
      ctx.strokeStyle = '#F3D29A';
      ctx.lineWidth = s * 0.06;
      rr(ctx, -s * 0.86, -s * 0.68, s * 1.72, s * 1.36, s * 0.16);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `italic 700 ${Math.round(s * 0.56)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Emirates', 0, s * 0.06);
      ctx.restore();
      return true;
    }

    case 25: {
      // PayPal: overlapping bold italic double P in navy + sky blue
      rr(ctx, -s * 1.0, -s * 0.86, s * 2.0, s * 1.72, s * 0.26);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.stroke();
      ctx.font = `italic 900 ${Math.round(s * 1.28)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#003087';
      ctx.fillText('P', -s * 0.16, -s * 0.04);
      ctx.fillStyle = '#0079C1';
      ctx.fillText('P', s * 0.18, s * 0.14);
      ctx.restore();
      return true;
    }

    case 26: {
      // eBay: iconic 4-color lowercase letters
      rr(ctx, -s * 1.1, -s * 0.72, s * 2.2, s * 1.44, s * 0.22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.stroke();
      const letters: Array<[string, string, number]> = [
        ['e', '#E53238', -s * 0.62],
        ['b', '#0064D2', -s * 0.2],
        ['a', '#F5AF02', s * 0.22],
        ['y', '#86B817', s * 0.64],
      ];
      ctx.font = `900 ${Math.round(s * 0.86)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [ch, col, lx] of letters) {
        ctx.fillStyle = col;
        ctx.fillText(ch, lx, s * 0.05);
      }
      ctx.restore();
      return true;
    }

    case 27: {
      // Shopify: green shopping tote bag + white italic S
      ctx.fillStyle = '#95BF47';
      ctx.beginPath();
      ctx.moveTo(-s * 0.6, -s * 0.42);
      ctx.lineTo(s * 0.6, -s * 0.36);
      ctx.lineTo(s * 0.76, s * 0.82);
      ctx.lineTo(-s * 0.76, s * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#5E8E3E';
      ctx.beginPath();
      ctx.moveTo(s * 0.36, -s * 0.38);
      ctx.lineTo(s * 0.6, -s * 0.36);
      ctx.lineTo(s * 0.76, s * 0.82);
      ctx.lineTo(s * 0.36, s * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5E8E3E';
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      ctx.arc(0, -s * 0.42, s * 0.28, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `italic 900 ${Math.round(s * 0.92)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('S', -s * 0.04, s * 0.26);
      ctx.restore();
      return true;
    }

    case 28: {
      // DHL: bold red italic DHL on yellow banner
      rr(ctx, -s * 1.1, -s * 0.72, s * 2.2, s * 1.44, s * 0.2);
      ctx.fillStyle = '#FFCC00';
      ctx.fill();
      ctx.fillStyle = '#D40511';
      ctx.font = `italic 900 ${Math.round(s * 0.8)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DHL', 0, s * 0.02);
      ctx.fillRect(-s * 0.98, s * 0.34, s * 1.96, s * 0.08);
      ctx.restore();
      return true;
    }

    case 29: {
      // Amazon: bold lowercase 'a' + orange smile arrow
      rr(ctx, -s * 1.02, -s * 0.84, s * 2.04, s * 1.68, s * 0.24);
      ctx.fillStyle = '#131921';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(s * 1.0)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('a', 0, -s * 0.16);
      ctx.strokeStyle = '#FF9900';
      ctx.lineWidth = s * 0.13;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.56, s * 0.34);
      ctx.quadraticCurveTo(0, s * 0.74, s * 0.58, s * 0.32);
      ctx.stroke();
      ctx.fillStyle = '#FF9900';
      ctx.beginPath();
      ctx.moveTo(s * 0.58, s * 0.32);
      ctx.lineTo(s * 0.36, s * 0.28);
      ctx.lineTo(s * 0.48, s * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 31: {
      // Mercedes-Benz: dark circle + metallic silver ring & 3-pointed star
      ctx.fillStyle = '#14171D';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#D8DEE9';
      ctx.lineWidth = s * 0.12;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#E5E9F0';
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.7);
        ctx.lineTo(-s * 0.11, -s * 0.02);
        ctx.lineTo(0, s * 0.05);
        ctx.lineTo(s * 0.11, -s * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      return true;
    }

    case 32: {
      // Porsche: black/gold/red heraldic crest shield
      ctx.fillStyle = '#C99A2E';
      ctx.beginPath();
      ctx.moveTo(-s * 0.74, -s * 0.8);
      ctx.lineTo(s * 0.74, -s * 0.8);
      ctx.lineTo(s * 0.64, s * 0.28);
      ctx.lineTo(0, s * 0.88);
      ctx.lineTo(-s * 0.64, s * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillRect(-s * 0.54, -s * 0.5, s * 0.52, s * 0.44);
      ctx.fillRect(0, -s * 0.04, s * 0.52, s * 0.36);
      ctx.fillStyle = '#C8102E';
      ctx.fillRect(0, -s * 0.5, s * 0.52, s * 0.44);
      ctx.fillRect(-s * 0.52, -s * 0.04, s * 0.5, s * 0.36);
      ctx.fillStyle = '#F7C948';
      ctx.fillRect(-s * 0.24, -s * 0.26, s * 0.48, s * 0.5);
      ctx.restore();
      return true;
    }

    case 34: {
      // Ferrari: iconic canary-yellow Scuderia shield + tricolor top
      ctx.fillStyle = '#FCD116';
      ctx.beginPath();
      ctx.moveTo(-s * 0.72, -s * 0.82);
      ctx.lineTo(s * 0.72, -s * 0.82);
      ctx.lineTo(s * 0.6, s * 0.3);
      ctx.lineTo(0, s * 0.88);
      ctx.lineTo(-s * 0.6, s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = s * 0.08;
      ctx.stroke();
      // Italian tricolor stripe across top
      ctx.fillStyle = '#009246';
      ctx.fillRect(-s * 0.62, -s * 0.74, s * 0.41, s * 0.2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-s * 0.21, -s * 0.74, s * 0.42, s * 0.2);
      ctx.fillStyle = '#CE2B37';
      ctx.fillRect(s * 0.21, -s * 0.74, s * 0.41, s * 0.2);
      // Bold black SF / stallion emblem
      ctx.fillStyle = '#111111';
      ctx.font = `900 ${Math.round(s * 0.74)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SF', 0, s * 0.14);
      ctx.restore();
      return true;
    }

    case 35: {
      // Amex: iconic blue square badge
      rr(ctx, -s * 0.94, -s * 0.84, s * 1.88, s * 1.68, s * 0.2);
      ctx.fillStyle = '#006FCF';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = s * 0.06;
      rr(ctx, -s * 0.82, -s * 0.72, s * 1.64, s * 1.44, s * 0.12);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(s * 0.54)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('AMEX', 0, s * 0.04);
      ctx.restore();
      return true;
    }

    case 37: {
      // Nvidia: signature vibrant green eye mark
      rr(ctx, -s * 1.04, -s * 0.82, s * 2.08, s * 1.64, s * 0.24);
      ctx.fillStyle = '#111111';
      ctx.fill();
      ctx.fillStyle = '#76B900';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.72, s * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.ellipse(s * 0.06, 0, s * 0.48, s * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#76B900';
      ctx.beginPath();
      ctx.arc(s * 0.02, 0, s * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return true;
    }

    case 39: {
      // Apple: iconic clean bitten silhouette + tilted leaf
      rr(ctx, -s * 0.96, -s * 0.88, s * 1.92, s * 1.76, s * 0.34);
      ctx.fillStyle = '#14171D';
      ctx.fill();
      ctx.fillStyle = '#F5F7FA';
      // Apple body
      ctx.beginPath();
      ctx.arc(-s * 0.18, s * 0.12, s * 0.36, 0, Math.PI * 2);
      ctx.arc(s * 0.18, s * 0.12, s * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, s * 0.24, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
      // Right bite cutout
      ctx.fillStyle = '#14171D';
      ctx.beginPath();
      ctx.arc(s * 0.46, s * 0.04, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      // Leaf
      ctx.fillStyle = '#F5F7FA';
      ctx.save();
      ctx.translate(s * 0.06, -s * 0.42);
      ctx.rotate(-0.6);
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.24, s * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      return true;
    }

    default:
      ctx.restore();
      return false;
  }
}
