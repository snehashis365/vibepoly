/**
 * Locally bundled real-life brand logos (SVG assets stored under /src/assets/logos/).
 * Zero external network calls at runtime, zero CORS taint, instant offline/GitHub Pages rendering.
 */
import blinkitUrl from '../assets/logos/blinkit.svg?url';
import zomatoUrl from '../assets/logos/zomato.svg?url';
import visaUrl from '../assets/logos/visa.svg?url';
import mastercardUrl from '../assets/logos/mastercard.svg?url';
import upiUrl from '../assets/logos/upi.svg?url';
import rupayUrl from '../assets/logos/rupay.svg?url';
import zaraUrl from '../assets/logos/zara.svg?url';
import adidasUrl from '../assets/logos/adidas.svg?url';
import nykaaUrl from '../assets/logos/nykaa.svg?url';
import kfcUrl from '../assets/logos/kfc.svg?url';
import mcdonaldsUrl from '../assets/logos/mcdonalds.svg?url';
import starbucksUrl from '../assets/logos/starbucks.svg?url';
import fedexUrl from '../assets/logos/fedex.svg?url';
import dhlUrl from '../assets/logos/dhl.svg?url';
import whatsappUrl from '../assets/logos/whatsapp.svg?url';
import instagramUrl from '../assets/logos/instagram.svg?url';
import youtubeUrl from '../assets/logos/youtube.svg?url';
import indigoUrl from '../assets/logos/indigo.svg?url';
import airindiaUrl from '../assets/logos/airindia.svg?url';
import akasaairUrl from '../assets/logos/akasaair.svg?url';
import ebayUrl from '../assets/logos/ebay.svg?url';
import flipkartUrl from '../assets/logos/flipkart.svg?url';
import amazonUrl from '../assets/logos/amazon.svg?url';
import marutisuzukiUrl from '../assets/logos/marutisuzuki.svg?url';
import mahindraUrl from '../assets/logos/mahindra.svg?url';
import tatamotorsUrl from '../assets/logos/tatamotors.svg?url';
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
  1: { url: blinkitUrl, bg: '#161616', pad: 0.08, radius: 0.18 },
  3: { url: zomatoUrl, bg: '#FFFFFF', pad: 0.06, radius: 0.16 },

  // Payment Platforms
  5: { url: visaUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  15: { url: mastercardUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  25: { url: upiUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },
  35: { url: rupayUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },

  // Clothing, Beauty & Shoes
  6: { url: zaraUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  8: { url: adidasUrl, bg: '#FFFFFF', pad: 0.1, radius: 0.16 },
  9: { url: nykaaUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },

  // Cafe & Fast Food
  11: { url: kfcUrl, bg: '#FFFFFF', pad: 0.08, radius: 0.16 },
  13: { url: mcdonaldsUrl, bg: '#DA291C', pad: 0.15, radius: 0.22 },
  14: { url: starbucksUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.22 },

  // Courier Services
  12: { url: fedexUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },
  28: { url: dhlUrl, bg: '#FFCC00', pad: 0.11, radius: 0.16 },

  // Social Media Apps
  16: { url: whatsappUrl, bg: '#FFFFFF', pad: 0.06, radius: 0.22 },
  18: { url: instagramUrl, bg: '#FFFFFF', pad: 0.11, radius: 0.22 },
  19: { url: youtubeUrl, bg: '#FFFFFF', pad: 0.09, radius: 0.18 },

  // Indian Airlines
  21: { url: indigoUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },
  23: { url: airindiaUrl, bg: '#FFFFFF', pad: 0.05, radius: 0.16 },
  24: { url: akasaairUrl, bg: '#FFFFFF', pad: 0.04, radius: 0.16 },

  // E-Commerce Giants
  26: { url: ebayUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },
  27: { url: flipkartUrl, bg: '#FFFFFF', pad: 0.04, radius: 0.16 },
  29: { url: amazonUrl, bg: '#FFFFFF', pad: 0.07, radius: 0.16 },

  // Indian Car Brands
  31: { url: marutisuzukiUrl, bg: '#FFFFFF', pad: 0.04, radius: 0.16 },
  32: { url: mahindraUrl, bg: '#FFFFFF', pad: 0.04, radius: 0.16 },
  34: { url: tatamotorsUrl, bg: '#FFFFFF', pad: 0.04, radius: 0.16 },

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
