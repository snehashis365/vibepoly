import type { GraphicsTier } from '../game/types';

export type ResolvedTier = 'high' | 'balanced' | 'eco';

export interface TierSettings {
  tier: ResolvedTier;
  maxDpr: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  anisotropy: number;
  atlasSize: number;
  dampFactor: number;
  isSoftwareGl: boolean;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function resolveTierSettings(
  requested: GraphicsTier,
  isSoftwareGl: boolean,
  maxGpuAnisotropy = 4
): TierSettings {
  if (isSoftwareGl) {
    return {
      tier: 'eco',
      maxDpr: 1,
      antialias: false,
      shadows: false,
      shadowMapSize: 512,
      anisotropy: Math.min(2, maxGpuAnisotropy),
      atlasSize: 2048,
      dampFactor: 0,
      isSoftwareGl: true,
    };
  }

  let effective: ResolvedTier;
  if (requested === 'auto') {
    const isMobile =
      typeof navigator !== 'undefined' &&
      /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent);
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    if (isMobile || cores <= 4) {
      effective = 'balanced';
    } else {
      effective = 'high';
    }
  } else {
    effective = requested;
  }

  if (effective === 'eco') {
    return {
      tier: 'eco',
      maxDpr: 1,
      antialias: false,
      shadows: false,
      shadowMapSize: 512,
      anisotropy: Math.min(2, maxGpuAnisotropy),
      atlasSize: 1024,
      dampFactor: 0.14,
      isSoftwareGl: false,
    };
  }

  if (effective === 'balanced') {
    return {
      tier: 'balanced',
      maxDpr: 1.5,
      antialias: true,
      shadows: true,
      shadowMapSize: 1024,
      anisotropy: Math.min(4, maxGpuAnisotropy),
      atlasSize: 2048,
      dampFactor: 0.1,
      isSoftwareGl: false,
    };
  }

  return {
    tier: 'high',
    maxDpr: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    anisotropy: Math.min(16, maxGpuAnisotropy),
    atlasSize: 2048,
    dampFactor: 0.08,
    isSoftwareGl: false,
  };
}
