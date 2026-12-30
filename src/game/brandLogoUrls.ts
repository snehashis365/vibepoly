/**
 * Locally bundled real-life brand logos (SVG assets stored under /src/assets/logos/).
 * Zero external network calls at runtime, zero CORS taint, instant offline/GitHub Pages rendering.
 */
import walmartUrl from '../assets/logos/walmart.svg?url';
import costcoUrl from '../assets/logos/costco.svg?url';
import visaUrl from '../assets/logos/visa.svg?url';
import mastercardUrl from '../assets/logos/mastercard.svg?url';
import paypalUrl from '../assets/logos/paypal.svg?url';
import amexUrl from '../assets/logos/amex.svg?url';
import zaraUrl from '../assets/logos/zara.svg?url';
import adidasUrl from '../assets/logos/adidas.svg?url';
import nikeUrl from '../assets/logos/nike.svg?url';
import kfcUrl from '../assets/logos/kfc.svg?url';
import mcdonaldsUrl from '../assets/logos/mcdonalds.svg?url';
import starbucksUrl from '../assets/logos/starbucks.svg?url';
import fedexUrl from '../assets/logos/fedex.svg?url';
import dhlUrl from '../assets/logos/dhl.svg?url';
import tiktokUrl from '../assets/logos/tiktok.svg?url';
import instagramUrl from '../assets/logos/instagram.svg?url';
import youtubeUrl from '../assets/logos/youtube.svg?url';
import deltaUrl from '../assets/logos/delta.svg?url';
import singaporeairlinesUrl from '../assets/logos/singaporeairlines.svg?url';
import emiratesUrl from '../assets/logos/emirates.svg?url';
import ebayUrl from '../assets/logos/ebay.svg?url';
import shopifyUrl from '../assets/logos/shopify.svg?url';
import amazonUrl from '../assets/logos/amazon.svg?url';
import mercedesUrl from '../assets/logos/mercedes.svg?url';
import porscheUrl from '../assets/logos/porsche.svg?url';
import ferrariUrl from '../assets/logos/ferrari.svg?url';
import nvidiaUrl from '../assets/logos/nvidia.svg?url';
import appleUrl from '../assets/logos/apple.svg?url';

export interface BrandLogoMeta {
  url: string;
  /** Optional rounded badge backing behind light-colored or wordmark logos for maximum contrast. */
  bg?: string;
  /** Inner padding fraction (0..0.3) inside the logo square. */
  pad?: number;
  /** Optional corner radius fraction (0..0.5). */
  radius?: number;
}

export const BRAND_LOGO_URLS: Record<number, BrandLogoMeta> = {
  // Everyday Essentials
  1: { url: walmartUrl, bg: '#FFFFFF', pad: 0.06, radius: 0.16 },
  3: { url: costcoUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },

  // Payment Platforms
  5: { url: visaUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  15: { url: mastercardUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  25: { url: paypalUrl, bg: '#FFFFFF', pad: 0.1, radius: 0.16 },
  35: { url: amexUrl, bg: '#FFFFFF', pad: 0.06, radius: 0.16 },

  // Clothing & Shoes
  6: { url: zaraUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  8: { url: adidasUrl, bg: '#FFFFFF', pad: 0.1, radius: 0.16 },
  9: { url: nikeUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },

  // Cafe & Fast Food
  11: { url: kfcUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  13: { url: mcdonaldsUrl, bg: '#DA291C', pad: 0.15, radius: 0.22 },
  14: { url: starbucksUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.22 },

  // Courier Services
  12: { url: fedexUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },
  28: { url: dhlUrl, bg: '#FFCC00', pad: 0.11, radius: 0.16 },

  // Social Media Apps
  16: { url: tiktokUrl, bg: '#FFFFFF', pad: 0.1, radius: 0.2 },
  18: { url: instagramUrl, bg: '#FFFFFF', pad: 0.11, radius: 0.22 },
  19: { url: youtubeUrl, bg: '#FFFFFF', pad: 0.09, radius: 0.18 },

  // Airlines
  21: { url: deltaUrl, bg: '#FFFFFF', pad: 0.09, radius: 0.16 },
  23: { url: singaporeairlinesUrl, bg: '#00266B', pad: 0.14, radius: 0.2 },
  24: { url: emiratesUrl, bg: '#D71921', pad: 0.13, radius: 0.2 },

  // E-Commerce Giants
  26: { url: ebayUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },
  27: { url: shopifyUrl, bg: '#FFFFFF', pad: 0.09, radius: 0.2 },
  29: { url: amazonUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },

  // Luxury Car Brands
  31: { url: mercedesUrl, bg: '#FFFFFF', pad: 0.1, radius: 0.5 },
  32: { url: porscheUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  34: { url: ferrariUrl, bg: '#FFED00', pad: 0.13, radius: 0.2 },

  // Tech & AI Giants
  37: { url: nvidiaUrl, bg: '#111827', pad: 0.13, radius: 0.2 },
  39: { url: appleUrl, bg: '#FFFFFF', pad: 0.12, radius: 0.2 },
};

type LoadedEntry =
  | { status: 'loading'; promise: Promise<HTMLImageElement | null> }
  | { status: 'loaded'; img: HTMLImageElement }
  | { status: 'failed' };

const imageCache = new Map<number, LoadedEntry>();

function loadSingleImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Loads a locally bundled SVG brand logo image (cached across atlas builds).
 */
export function loadBrandLogoImage(spaceIndex: number): Promise<HTMLImageElement | null> {
  const meta = BRAND_LOGO_URLS[spaceIndex];
  if (!meta) return Promise.resolve(null);

  const cached = imageCache.get(spaceIndex);
  if (cached?.status === 'loaded') return Promise.resolve(cached.img);
  if (cached?.status === 'failed') return Promise.resolve(null);
  if (cached?.status === 'loading') return cached.promise;

  const promise = loadSingleImage(meta.url).then((img) => {
    if (img) {
      imageCache.set(spaceIndex, { status: 'loaded', img });
      return img;
    }
    imageCache.set(spaceIndex, { status: 'failed' });
    return null;
  });

  imageCache.set(spaceIndex, { status: 'loading', promise });
  return promise;
}

export function getCachedBrandLogoImage(spaceIndex: number): HTMLImageElement | null {
  const entry = imageCache.get(spaceIndex);
  return entry?.status === 'loaded' ? entry.img : null;
}
