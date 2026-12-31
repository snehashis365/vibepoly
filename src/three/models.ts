import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TOKEN_OPTIONS } from '../game/boardData';
import type { TokenShape } from '../game/types';
import {
  buildDieBumpTexture,
  buildDieFaceTexture,
  buildHQWindowTexture,
  buildPlayerMedallionTexture,
  buildPlayerPinTexture,
} from './atlas';

let sharedHQWindowTex: THREE.CanvasTexture | null = null;
function getHQWindowTexture(): THREE.CanvasTexture {
  if (!sharedHQWindowTex) sharedHQWindowTex = buildHQWindowTexture();
  return sharedHQWindowTex;
}

function makeStd(color: string | number, roughness: number, metalness: number, envMapIntensity = 0.5) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity });
}

function makeAccent(color: string) {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.02,
    roughness: 0.28,
    metalness: 0.14,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.72,
  });
}

export interface PlayerTokenHandle {
  group: THREE.Group;
  pinSprite: THREE.Sprite;
  /** Smoothly transitions the token between idle medallion/poker-chip (0) and active chess pawn + floating orb (1). */
  setActiveBlend: (blend: number) => void;
  dispose: () => void;
}

function getFinishPalette(shape: TokenShape): { rimHex: string; inlayHex: string; metalness: number; roughness: number } {
  const opt = TOKEN_OPTIONS.find((t) => t.id === shape) ?? TOKEN_OPTIONS[0];
  if (shape === 'card_stack') {
    return { rimHex: opt.rimHex, inlayHex: opt.inlayHex, metalness: 0.55, roughness: 0.42 };
  }
  if (shape === 'diamond') {
    return { rimHex: opt.rimHex, inlayHex: opt.inlayHex, metalness: 0.22, roughness: 0.2 };
  }
  return { rimHex: opt.rimHex, inlayHex: opt.inlayHex, metalness: 0.88, roughness: 0.22 };
}

/**
 * Creates a hybrid customizable player token pivoted at bottom-center (y = 0):
 * - Idle (blend = 0): weighted poker-chip medallion displaying avatar photo / initials flat on top.
 * - Active (blend = 1): sculpted chess pawn rises from the center with a floating camera-facing avatar orb.
 */
export function createPlayerToken(
  shape: TokenShape,
  accentColor: string,
  shadowTexture: THREE.Texture,
  initials = '?',
  avatarDataUrl: string | null = null,
  onTextureUpdate?: () => void
): PlayerTokenHandle {
  const group = new THREE.Group();
  const finish = getFinishPalette(shape);

  const primary = makeAccent(accentColor);
  const dark = makeStd('#161B23', 0.52, 0.24, 0.35);
  const rimMat = makeStd(finish.rimHex, finish.roughness, finish.metalness, 1.15);
  const inlayMat = makeStd(finish.inlayHex, 0.34, 0.12, 0.35);

  const createdGeos: THREE.BufferGeometry[] = [];
  const createdMats: THREE.Material[] = [primary, dark, rimMat, inlayMat];
  const createdTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    createdGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    createdMats.push(m);
    return m;
  };

  // --- Idle Layer: Weighted Poker-Chip Medallion ---
  const chipGroup = new THREE.Group();

  // Dark grounding skirt for sharp contrast against bright white board tiles
  const baseSkirt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.365, 0.39, 0.032, 32)), dark);
  baseSkirt.position.y = 0.016;
  baseSkirt.castShadow = true;
  baseSkirt.receiveShadow = true;
  chipGroup.add(baseSkirt);

  // Thick glossy poker-chip body in the player's accent color
  const chipBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.362, 0.115, 32)), primary);
  chipBody.position.y = 0.088;
  chipBody.castShadow = true;
  chipBody.receiveShadow = true;
  chipGroup.add(chipBody);

  // 6 signature poker-chip edge stripes around the rim
  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.095, 0.045));
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const stripe = new THREE.Mesh(stripeGeo, inlayMat);
    stripe.position.set(Math.cos(angle) * 0.34, 0.09, Math.sin(angle) * 0.34);
    stripe.rotation.y = -angle + Math.PI / 2;
    chipGroup.add(stripe);
  }

  // Customizable metallic bezel rim
  const outerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.34, 0.025, 10, 32)), rimMat);
  outerRim.rotation.x = Math.PI / 2;
  outerRim.position.y = 0.145;
  chipGroup.add(outerRim);

  // Flat top circular medallion face mapped with the player's avatar photo or 1-2 letter initials
  const medallionTex = buildPlayerMedallionTexture(initials, accentColor, avatarDataUrl, onTextureUpdate);
  createdTex.push(medallionTex);
  const medallionFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: medallionTex,
      roughness: 0.32,
      metalness: 0.05,
      envMapIntensity: 0.3,
    })
  );
  const medallionFace = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.312, 32)), medallionFaceMat);
  medallionFace.rotation.x = -Math.PI / 2;
  medallionFace.position.y = 0.15;
  medallionFace.receiveShadow = true;
  chipGroup.add(medallionFace);

  group.add(chipGroup);

  // --- Active Layer: Sculpted Chess Pawn Stem (rises smoothly when blend > 0) ---
  const pawnGroup = new THREE.Group();
  pawnGroup.position.y = 0.145;

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.22, 0.0),
    new THREE.Vector2(0.2, 0.06),
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0.09, 0.32),
    new THREE.Vector2(0.115, 0.48),
    new THREE.Vector2(0.185, 0.56),
    new THREE.Vector2(0.12, 0.62),
    new THREE.Vector2(0.0, 0.62),
  ];
  const pawnBody = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(profile, 28)), primary);
  pawnBody.castShadow = true;
  pawnBody.receiveShadow = true;
  pawnGroup.add(pawnBody);

  const collarRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.175, 0.024, 8, 24)), rimMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.555;
  pawnGroup.add(collarRing);

  const waistRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.18, 0.02, 8, 24)), rimMat);
  waistRing.rotation.x = Math.PI / 2;
  waistRing.position.y = 0.08;
  pawnGroup.add(waistRing);

  pawnGroup.visible = false;
  group.add(pawnGroup);

  // Grounded radial contact shadow disc
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: 0.72 })
  );
  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.06, 1.06)), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.012;
  group.add(shadowPlane);

  // Floating camera-facing circular avatar orb (emerges above the chess pawn crown on active turn)
  const pinTex = buildPlayerPinTexture(initials, accentColor, avatarDataUrl, onTextureUpdate);
  createdTex.push(pinTex);
  const pinMat = trackMat(
    new THREE.SpriteMaterial({
      map: pinTex,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      opacity: 0,
    })
  );
  const pinSprite = new THREE.Sprite(pinMat);
  pinSprite.position.set(0, 0.25, 0);
  pinSprite.scale.set(0.01, 0.01, 1);
  pinSprite.renderOrder = 30;
  pinSprite.visible = false;
  group.add(pinSprite);

  const setActiveBlend = (rawBlend: number) => {
    const b = Math.max(0, Math.min(1, rawBlend));
    if (b <= 0.005) {
      pawnGroup.visible = false;
      pinSprite.visible = false;
      medallionFaceMat.opacity = 1;
      shadowPlane.scale.setScalar(1);
      return;
    }
    pawnGroup.visible = true;
    const xzScale = THREE.MathUtils.lerp(0.65, 1.0, b);
    pawnGroup.scale.set(xzScale, b, xzScale);

    pinSprite.visible = true;
    const orbScale = THREE.MathUtils.lerp(0.18, 0.62, b);
    const orbY = THREE.MathUtils.lerp(0.28, 1.18, b);
    pinSprite.position.set(0, orbY, 0);
    pinSprite.scale.set(orbScale, orbScale, 1);
    pinMat.opacity = Math.min(1, b * 1.15);

    shadowPlane.scale.setScalar(THREE.MathUtils.lerp(1, 1.18, b));
  };

  setActiveBlend(0);

  return {
    group,
    pinSprite,
    setActiveBlend,
    dispose: () => {
      createdGeos.forEach((g) => g.dispose());
      createdMats.forEach((m) => m.dispose());
      createdTex.forEach((t) => t.dispose());
    },
  };
}

/**
 * Builds the 5-tier property upgrade miniature group:
 * 1..4 = growing rows of Store / Retail / Flagship / Hub blocks
 * 5 = Single iconic brass-crowned Global HQ skyscraper
 */
export function createUpgradeGroup(level: number, color: string): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = makeStd(level >= 5 ? '#1B222E' : '#EAE4D8', 0.44, level >= 5 ? 0.38 : 0.04, 0.35);
  const baseTrimMat = makeStd('#2B313C', 0.62, 0.18, 0.25);
  const accentMat = makeAccent(color);
  const brassMat = makeStd('#E0AF45', 0.22, 0.9, 1.15);
  const glassMat =
    level >= 5
      ? new THREE.MeshStandardMaterial({
          map: getHQWindowTexture(),
          roughness: 0.16,
          metalness: 0.42,
          envMapIntensity: 0.85,
        })
      : makeStd('#5B9BD5', 0.16, 0.55, 0.8);

  if (level >= 5) {
    // Global HQ Skyscraper with grounded dark base & illuminated window curtain wall
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.14, 0.46), baseTrimMat);
    plinth.position.y = 0.07;
    const accentTrim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.42), accentMat);
    accentTrim.position.y = 0.16;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.94, 0.36), bodyMat);
    tower.position.y = 0.64;
    const glassBand = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.68, 0.38), glassMat);
    glassBand.position.y = 0.66;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.1, 0.42), brassMat);
    crown.position.y = 1.14;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.055, 0.3, 8), brassMat);
    spire.position.y = 1.33;
    group.add(plinth, accentTrim, tower, glassBand, crown, spire);
  } else {
    const count = Math.min(4, Math.max(0, level));
    const spacing = 0.36;
    const startX = -((count - 1) * spacing) / 2;
    for (let i = 0; i < count; i++) {
      const h = 0.22 + (level - 1) * 0.045;
      const b = new THREE.Group();
      b.position.x = startX + i * spacing;
      const footing = new THREE.Mesh(new THREE.BoxGeometry(0.305, 0.045, 0.325), baseTrimMat);
      footing.position.y = 0.0225;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, h, 0.3), bodyMat);
      base.position.y = h / 2 + 0.02;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.34), accentMat);
      roof.position.y = h + 0.06;
      const windowBand = new THREE.Mesh(new THREE.BoxGeometry(0.292, h * 0.35, 0.15), glassMat);
      windowBand.position.y = h * 0.56 + 0.02;
      b.add(footing, base, roof, windowBand);
      group.add(b);
    }
  }

  group.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return group;
}

/**
 * Creates a rounded 3D die with materials mapped in BoxGeometry order:
 * 0:+X (2), 1:-X (5), 2:+Y (1), 3:-Y (6), 4:+Z (3), 5:-Z (4).
 */
export function createDiceMesh(): { mesh: THREE.Mesh; dispose: () => void } {
  const facePips = [2, 5, 1, 6, 3, 4];
  const textures = facePips.map((n) => buildDieFaceTexture(n));
  const bumpTextures = facePips.map((n) => buildDieBumpTexture(n));
  const materials = textures.map(
    (tex, i) =>
      new THREE.MeshPhysicalMaterial({
        map: tex,
        bumpMap: bumpTextures[i],
        bumpScale: 0.048,
        color: 0xffffff,
        roughness: 0.2,
        metalness: 0.04,
        clearcoat: 0.65,
        clearcoatRoughness: 0.14,
        envMapIntensity: 0.65,
      })
  );
  const geo = new RoundedBoxGeometry(1.05, 1.05, 1.05, 3, 0.15);
  const mesh = new THREE.Mesh(geo, materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return {
    mesh,
    dispose: () => {
      geo.dispose();
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      bumpTextures.forEach((t) => t.dispose());
    },
  };
}

/** Returns exact Euler rotation placing the given die value (1..6) strictly face-up (+Y). */
export function getDieTopQuaternion(value: number, yaw = 0): THREE.Quaternion {
  const baseEuler = new THREE.Euler(0, 0, 0);
  switch (value) {
    case 1: // +Y is already 1
      baseEuler.set(0, 0, 0);
      break;
    case 6: // -Y -> rotate X by PI
      baseEuler.set(Math.PI, 0, 0);
      break;
    case 2: // +X -> rotate Z by +PI/2
      baseEuler.set(0, 0, Math.PI / 2);
      break;
    case 5: // -X -> rotate Z by -PI/2
      baseEuler.set(0, 0, -Math.PI / 2);
      break;
    case 3: // +Z -> rotate X by -PI/2
      baseEuler.set(-Math.PI / 2, 0, 0);
      break;
    case 4: // -Z -> rotate X by +PI/2
      baseEuler.set(Math.PI / 2, 0, 0);
      break;
    default:
      baseEuler.set(0, 0, 0);
  }
  const qBase = new THREE.Quaternion().setFromEuler(baseEuler);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  return qYaw.multiply(qBase);
}
