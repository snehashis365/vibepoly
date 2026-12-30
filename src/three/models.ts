import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { TokenShape } from '../game/types';
import { buildDieBumpTexture, buildDieFaceTexture, buildHQWindowTexture, buildPlayerPinTexture } from './atlas';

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
  dispose: () => void;
}

/**
 * Creates a bold, high-contrast composite miniature player token pivoted at bottom-center (y = 0)
 * with a 3-layer color-coded pedestal and camera-facing overhead location pin blip.
 */
export function createPlayerToken(
  shape: TokenShape,
  accentColor: string,
  shadowTexture: THREE.Texture,
  initial = '?'
): PlayerTokenHandle {
  const group = new THREE.Group();
  const primary = makeAccent(accentColor);
  const dark = makeStd('#161B23', 0.52, 0.24, 0.35);
  const brass = makeStd('#E6B44C', 0.22, 0.9, 1.15);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#5DA9E9',
    roughness: 0.1,
    metalness: 0.32,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.95,
  });
  const ivory = makeStd('#EAE5DA', 0.38, 0.04, 0.22);

  const createdGeos: THREE.BufferGeometry[] = [];
  const createdMats: THREE.Material[] = [primary, dark, brass, glass, ivory];
  const createdTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    createdGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    createdMats.push(m);
    return m;
  };

  // High-contrast pedestal with dark grounding skirt so every token pops sharply against light tiles
  const baseSkirt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.355, 0.38, 0.028, 24)), dark);
  baseSkirt.position.y = 0.014;
  baseSkirt.castShadow = true;
  baseSkirt.receiveShadow = true;
  group.add(baseSkirt);

  const baseOuter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.355, 0.062, 24)), primary);
  baseOuter.position.y = 0.056;
  baseOuter.castShadow = true;
  baseOuter.receiveShadow = true;
  group.add(baseOuter);

  const baseWhiteRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.285, 0.305, 0.03, 24)), ivory);
  baseWhiteRing.position.y = 0.089;
  baseWhiteRing.receiveShadow = true;
  group.add(baseWhiteRing);

  const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.335, 0.022, 8, 28)), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.08;
  group.add(rim);

  const model = new THREE.Group();
  model.position.y = 0.095;

  if (shape === 'sports_car') {
    const chassis = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.54, 0.14, 0.3, 2, 0.035)), primary);
    chassis.position.y = 0.12;
    const hood = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.22, 0.08, 0.25, 2, 0.025)), primary);
    hood.position.set(0.16, 0.19, 0);
    const cabin = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.25, 0.13, 0.23, 2, 0.04)), glass);
    cabin.position.set(-0.04, 0.24, 0);
    const roofStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.02, 0.07)), ivory);
    roofStripe.position.set(-0.04, 0.31, 0);
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.032, 0.33)), brass);
    wing.position.set(-0.24, 0.27, 0);
    const wingPillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.09, 0.16)), dark);
    wingPillar.position.set(-0.23, 0.21, 0);
    model.add(chassis, hood, cabin, roofStripe, wing, wingPillar);
    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 14));
    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.08, 12));
    for (const [wx, wz] of [[-0.16, 0.145], [0.16, 0.145], [-0.16, -0.145], [0.16, -0.145]]) {
      const w = new THREE.Mesh(wheelGeo, dark);
      w.rotation.x = Math.PI / 2;
      w.position.set(wx, 0.085, wz);
      const hub = new THREE.Mesh(hubGeo, ivory);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(wx, 0.085, wz);
      model.add(w, hub);
    }
    const hlGeo = trackGeo(new THREE.SphereGeometry(0.035, 10, 10));
    const hlMat = trackMat(makeStd('#FEF08A', 0.2, 0.1, 0.2));
    const hl1 = new THREE.Mesh(hlGeo, hlMat);
    hl1.position.set(0.265, 0.14, 0.09);
    const hl2 = new THREE.Mesh(hlGeo, hlMat);
    hl2.position.set(0.265, 0.14, -0.09);
    model.add(hl1, hl2);
  } else if (shape === 'private_jet') {
    const stand = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.065, 0.24, 10)), brass);
    stand.position.y = 0.12;
    const fuselage = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.085, 0.44, 6, 16)), primary);
    fuselage.rotation.z = Math.PI / 2;
    fuselage.rotation.y = 0.0;
    fuselage.position.y = 0.31;
    const nose = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.085, 0.18, 16)), brass);
    nose.rotation.z = -Math.PI / 2;
    nose.position.set(0.37, 0.31, 0);
    const cockpit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.055, 0.11)), glass);
    cockpit.position.set(0.21, 0.37, 0);
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.19, 0.03, 0.68)), ivory);
    wing.position.set(0.0, 0.29, 0);
    const tipGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.08, 0.025));
    const tip1 = new THREE.Mesh(tipGeo, primary);
    tip1.position.set(-0.02, 0.33, 0.34);
    const tip2 = new THREE.Mesh(tipGeo, primary);
    tip2.position.set(-0.02, 0.33, -0.34);
    const tailFin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.22, 0.034)), primary);
    tailFin.position.set(-0.24, 0.42, 0);
    const hTail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.026, 0.28)), ivory);
    hTail.position.set(-0.26, 0.34, 0);
    const podGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.035, 0.15, 10));
    const pod1 = new THREE.Mesh(podGeo, dark);
    pod1.rotation.z = Math.PI / 2;
    pod1.position.set(-0.04, 0.24, 0.17);
    const pod2 = new THREE.Mesh(podGeo, dark);
    pod2.rotation.z = Math.PI / 2;
    pod2.position.set(-0.04, 0.24, -0.17);
    model.add(stand, fuselage, nose, cockpit, wing, tip1, tip2, tailFin, hTail, pod1, pod2);
  } else if (shape === 'espresso_cup') {
    const saucer = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.18, 0.055, 22)), ivory);
    saucer.position.y = 0.028;
    const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.2, 0.145, 0.36, 22)), primary);
    cup.position.y = 0.22;
    const cupRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.195, 0.022, 8, 22)), ivory);
    cupRim.rotation.x = Math.PI / 2;
    cupRim.position.y = 0.398;
    const brewMat = trackMat(makeStd('#3E2212', 0.22, 0.08, 0.25));
    const brew = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.175, 0.175, 0.028, 18)), brewMat);
    brew.position.y = 0.39;
    const foam = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.075, 0.015, 8, 18)), ivory);
    foam.rotation.x = Math.PI / 2;
    foam.position.y = 0.405;
    const handle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.105, 0.03, 10, 18, Math.PI * 1.15)), brass);
    handle.position.set(0.18, 0.23, 0);
    handle.rotation.z = -Math.PI / 2;
    const puffGeo = trackGeo(new THREE.SphereGeometry(0.055, 10, 10));
    const puff1 = new THREE.Mesh(puffGeo, ivory);
    puff1.position.set(-0.04, 0.5, 0);
    const puff2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.04, 10, 10)), ivory);
    puff2.position.set(0.05, 0.56, 0.02);
    model.add(saucer, cup, cupRim, brew, foam, handle, puff1, puff2);
  } else if (shape === 'shopping_bag') {
    const bag = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.42, 0.44, 0.24, 2, 0.03)), primary);
    bag.position.y = 0.22;
    const collar = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.44, 0.065, 0.26, 2, 0.02)), ivory);
    collar.position.y = 0.42;
    const frontStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.3, 0.255)), ivory);
    frontStripe.position.y = 0.21;
    const hGeo = trackGeo(new THREE.TorusGeometry(0.115, 0.024, 8, 18, Math.PI));
    const h1 = new THREE.Mesh(hGeo, brass);
    h1.position.set(0, 0.445, 0.075);
    const h2 = new THREE.Mesh(hGeo, brass);
    h2.position.set(0, 0.445, -0.075);
    const clasp = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.065, 0)), brass);
    clasp.position.set(0, 0.26, 0.135);
    model.add(bag, collar, frontStripe, h1, h2, clasp);
  } else if (shape === 'card_stack') {
    const cardGeo = trackGeo(new RoundedBoxGeometry(0.48, 0.065, 0.32, 2, 0.018));
    const c1 = new THREE.Mesh(cardGeo, dark);
    c1.position.y = 0.07;
    c1.rotation.y = 0.18;
    const c2 = new THREE.Mesh(cardGeo, primary);
    c2.position.y = 0.17;
    c2.rotation.y = -0.08;
    const c3 = new THREE.Mesh(cardGeo, brass);
    c3.position.y = 0.27;
    c3.rotation.y = 0.05;
    const chip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.02, 0.09)), ivory);
    chip.position.set(-0.11, 0.312, 0.02);
    chip.rotation.y = 0.05;
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.018, 0.055)), ivory);
    bar.position.set(0.01, 0.312, -0.085);
    bar.rotation.y = 0.05;
    model.add(c1, c2, c3, chip, bar);
  } else if (shape === 'courier_box') {
    const kraftMat = trackMat(makeStd('#D49B57', 0.72, 0.04, 0.18));
    const crate = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.44, 0.36, 0.38, 2, 0.025)), kraftMat);
    crate.position.y = 0.18;
    const tape1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.455, 0.042, 0.11)), primary);
    tape1.position.y = 0.36;
    const tape2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.375, 0.395)), primary);
    tape2.position.y = 0.185;
    const label = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.13, 0.02)), ivory);
    label.position.set(0.09, 0.2, 0.195);
    const seal = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 16)), brass);
    seal.position.set(0, 0.385, 0);
    model.add(crate, tape1, tape2, label, seal);
  } else if (shape === 'smartphone') {
    const stand = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.32, 0.06, 0.22, 2, 0.018)), brass);
    stand.position.y = 0.03;
    const body = new THREE.Mesh(trackGeo(new RoundedBoxGeometry(0.32, 0.56, 0.068, 2, 0.025)), primary);
    body.position.y = 0.32;
    body.rotation.x = -0.18;
    const screen = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.46, 0.018)), glass);
    screen.position.set(0, 0.32, 0.038);
    screen.rotation.x = -0.18;
    const island = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.03, 0.022)), dark);
    island.position.set(0, 0.51, 0.012);
    island.rotation.x = -0.18;
    const homeBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.018, 0.02)), ivory);
    homeBar.position.set(0, 0.14, 0.08);
    homeBar.rotation.x = -0.18;
    model.add(stand, body, screen, island, homeBar);
  } else {
    // Iconic faceted royal crown diamond in a sculpted brass goblet setting
    const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.16, 0.14, 12)), brass);
    stem.position.y = 0.07;
    const cupRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.18, 0.028, 8, 16)), brass);
    cupRing.rotation.x = Math.PI / 2;
    cupRing.position.y = 0.16;
    const gemLow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.27, 0.3, 8)), primary);
    gemLow.rotation.x = Math.PI;
    gemLow.position.y = 0.27;
    const gemTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.17, 0.27, 0.14, 8)), primary);
    gemTop.position.y = 0.485;
    const crownBand = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.2, 0.024, 8, 16)), ivory);
    crownBand.rotation.x = Math.PI / 2;
    crownBand.position.y = 0.55;
    const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.06, 12, 12)), brass);
    finial.position.y = 0.61;
    model.add(stem, cupRing, gemLow, gemTop, crownBand, finial);
  }

  model.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  group.add(model);

  // Grounded radial contact shadow disc
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: 0.7 })
  );
  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.02, 1.02)), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.012;
  group.add(shadowPlane);

  // Floating camera-facing player blip / initial pin right above the figure
  const pinTex = buildPlayerPinTexture(initial, accentColor);
  createdTex.push(pinTex);
  const pinMat = trackMat(
    new THREE.SpriteMaterial({
      map: pinTex,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    })
  );
  const pinSprite = new THREE.Sprite(pinMat);
  pinSprite.position.set(0, 1.18, 0);
  pinSprite.scale.set(0.46, 0.46, 1);
  pinSprite.renderOrder = 20;
  group.add(pinSprite);

  return {
    group,
    pinSprite,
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
