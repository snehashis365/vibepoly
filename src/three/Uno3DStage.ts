import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { canPlayCard } from '../uno/deck';
import type { UnoCard, UnoClientView, UnoLogEvent } from '../uno/types';
import { UNO_3D_COLOR_HEX, UnoTextureCache } from './unoTextures';

const CARD_W = 0.96;
const CARD_H = 1.44;
const CARD_D = 0.022;
const CARD_RADIUS = 0.11;
const TABLE_RADIUS = 6.2;
const DRAW_PILE_POS = new THREE.Vector3(-1.02, 0.02, -0.1);
const DISCARD_PILE_POS = new THREE.Vector3(1.02, 0.02, -0.1);
const VIEWER_HAND_ORIGIN = new THREE.Vector3(0, 1.35, 4.4);

export interface Uno3DCallbacks {
  onPlayCard: (card: UnoCard) => void;
  onDrawCard: () => void;
  onWebGLContextLost?: () => void;
}

export interface UnoQueuedStep {
  view: UnoClientView;
  events: UnoLogEvent[];
  onStart?: () => void;
  onComplete?: () => void;
}

const AMBIENT_TINTS: Record<string, { ground: string; rim: string; sky: string }> = {
  [UNO_3D_COLOR_HEX.red]: { ground: '#4a151c', rim: '#ff9ea6', sky: '#ffd9dc' },
  [UNO_3D_COLOR_HEX.yellow]: { ground: '#473a0a', rim: '#ffe994', sky: '#fff4d4' },
  [UNO_3D_COLOR_HEX.green]: { ground: '#0d4022', rim: '#8ff0b3', sky: '#d8fce4' },
  [UNO_3D_COLOR_HEX.blue]: { ground: '#0d2b52', rim: '#8cc7ff', sky: '#d8ebff' },
};

interface HandCardMesh {
  card: UnoCard;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  haloMesh: THREE.Mesh | null;
  basePos: THREE.Vector3;
  baseAngle: number;
  playable: boolean;
  selected: boolean;
}

interface FlyingCardAnim {
  obj: THREE.Object3D;
  start: THREE.Vector3;
  mid?: THREE.Vector3; // optional landing spot before sliding to end!
  end: THREE.Vector3;
  startRot: THREE.Euler;
  endRot: THREE.Euler;
  arcHeight: number;
  elapsed: number;
  delay: number;
  duration: number;
  slideFraction?: number; // portion of duration spent sliding flat on table after landing
  spinY: number;
}

interface SeatShakeAnim {
  playerId: string;
  elapsed: number;
  duration: number;
}

interface ShockwaveAnim {
  mesh: THREE.Mesh;
  elapsed: number;
  duration: number;
  maxScale: number;
}

interface PopSpriteAnim {
  sprite: THREE.Sprite;
  elapsed: number;
  duration: number;
  baseY: number;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** Creates a true rounded-rectangle THREE.Shape centered at (0, 0) in XY. */
function makeRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/** Normalizes ShapeGeometry UVs from world XY into clean [0..1] card texture space. */
function normalizePlanarUVs(geo: THREE.ShapeGeometry, w: number, h: number): void {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, x / w + 0.5, y / h + 0.5);
  }
  uv.needsUpdate = true;
}

export class Uno3DStage {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget;
  private textures = new UnoTextureCache();

  // Shared true rounded-rectangle card geometries (zero rectangular corners!)
  private cardCoreGeo: THREE.ExtrudeGeometry;
  private cardFaceGeo: THREE.ShapeGeometry;
  private cardHaloGeo: THREE.ShapeGeometry;
  private coreMat: THREE.MeshStandardMaterial;
  private backFaceMat: THREE.MeshBasicMaterial;
  private haloMat: THREE.MeshBasicMaterial;

  private drawPileGroup = new THREE.Group();
  private drawHitMesh: THREE.Mesh;
  private discardPileGroup = new THREE.Group();
  private opponentsGroup = new THREE.Group();
  private opponentSeats = new Map<string, THREE.Group>();
  private handGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private glowRingMat: THREE.MeshBasicMaterial;
  private arrowRingMesh: THREE.Mesh;
  private arrowRingMat: THREE.MeshBasicMaterial;
  private centerLight: THREE.PointLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private skyMat: THREE.MeshBasicMaterial;
  private targetGroundColor = new THREE.Color('#4a151c');
  private targetRimColor = new THREE.Color('#ff9ea6');
  private targetSkyTint = new THREE.Color('#ffd9dc');
  private motes: THREE.Points;

  private handEntries: HandCardMesh[] = [];
  private seatPositions = new Map<string, THREE.Vector3>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private hoveredCardId: string | null = null;
  private hoveredDraw = false;
  private pointerDownPos = { x: 0, y: 0 };

  private currentDirection: 1 | -1 = 1;
  private arrowSpinBoost = 0;
  private targetGlowColor = new THREE.Color(UNO_3D_COLOR_HEX.red);
  private isMyTurn = false;
  private canDrawNow = false;
  private selectedWildCardId: string | null = null;
  private disposed = false;
  private rafId = 0;
  private lastTime = 0;
  private resizeObs: ResizeObserver;
  private elapsedTotal = 0;
  private defaultCamPos = new THREE.Vector3(0, 6.2, 9.7);
  private defaultCamTarget = new THREE.Vector3(0, 0.55, 0.2);

  private displayedView: UnoClientView | null = null;
  private viewerId = '';
  private animQueue: UnoQueuedStep[] = [];
  private activeStep: UnoQueuedStep | null = null;
  private flyingCards: FlyingCardAnim[] = [];
  private shockwaves: ShockwaveAnim[] = [];
  private popSprites: PopSpriteAnim[] = [];
  private seatShakes: SeatShakeAnim[] = [];
  private stepTimer = 0;
  private stepDuration = 0;
  private discardImpactBounce = 0;
  private cameraShake = 0;

  constructor(
    private container: HTMLElement,
    private callbacks: Uno3DCallbacks
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1c243d');
    this.scene.fog = new THREE.Fog('#1e2236', 18, 40);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < 640 ? 55 : 44, w / h, 0.2, 70);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultCamTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 16.0;
    this.controls.minPolarAngle = 0.32;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minAzimuthAngle = -Math.PI * 0.38;
    this.controls.maxAzimuthAngle = Math.PI * 0.38;
    this.controls.enablePan = false;
    this.controls.update();

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.38;

    // Warm twilight lounge sky dome (subtly tinted by active color)
    const skyGeo = new THREE.SphereGeometry(34, 32, 24);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.textures.getRoomBackdrop(),
      color: this.targetSkyTint.clone(),
      side: THREE.BackSide,
      fog: false,
      toneMapped: false,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    this.motes = this.createAmbientMotes();
    this.scene.add(this.motes);

    // Dynamic table lighting driven by current active color
    this.hemiLight = new THREE.HemisphereLight('#ffe9c8', '#4a151c', 0.85);
    this.scene.add(this.hemiLight);

    const key = new THREE.DirectionalLight('#fff0d6', 1.35);
    key.position.set(4, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 28;
    const d = 9.5;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0006;
    this.scene.add(key);

    this.rimLight = new THREE.DirectionalLight('#ff9ea6', 0.9);
    this.rimLight.position.set(-6, 6, -8);
    this.scene.add(this.rimLight);

    this.centerLight = new THREE.PointLight(UNO_3D_COLOR_HEX.red, 2.4, 12, 1.35);
    this.centerLight.position.set(0, 2.0, 0);
    this.scene.add(this.centerLight);

    // True rounded-corner card geometries (laid flat on XZ plane: +Y is top face)
    const cardShape = makeRoundedRectShape(CARD_W, CARD_H, CARD_RADIUS);
    this.cardCoreGeo = new THREE.ExtrudeGeometry(cardShape, {
      depth: CARD_D,
      bevelEnabled: false,
      curveSegments: 10,
    });
    this.cardCoreGeo.rotateX(-Math.PI / 2);
    this.cardCoreGeo.translate(0, -CARD_D / 2, 0);

    this.cardFaceGeo = new THREE.ShapeGeometry(cardShape, 10);
    normalizePlanarUVs(this.cardFaceGeo, CARD_W, CARD_H);
    this.cardFaceGeo.rotateX(-Math.PI / 2);

    const haloShape = makeRoundedRectShape(CARD_W + 0.08, CARD_H + 0.08, CARD_RADIUS + 0.035);
    this.cardHaloGeo = new THREE.ShapeGeometry(haloShape, 10);
    this.cardHaloGeo.rotateX(-Math.PI / 2);

    this.coreMat = new THREE.MeshStandardMaterial({
      color: '#f7f8fb',
      roughness: 0.52,
      metalness: 0.0,
    });
    this.backFaceMat = new THREE.MeshBasicMaterial({
      map: this.textures.getCardBack(),
      transparent: true,
      alphaTest: 0.05,
      toneMapped: false,
    });
    this.haloMat = new THREE.MeshBasicMaterial({
      color: '#ffe04d',
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });

    this.buildTable();

    // Glowing active-color inlaid ring
    const ringGeo = new THREE.RingGeometry(2.05, 2.22, 72);
    ringGeo.rotateX(-Math.PI / 2);
    this.glowRingMat = new THREE.MeshBasicMaterial({
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const glowRing = new THREE.Mesh(ringGeo, this.glowRingMat);
    glowRing.position.set(0, 0.02, -0.1);
    this.scene.add(glowRing);

    // Prominent flat Y-axis rotating direction arrows ring
    const arrowGeo = new THREE.PlaneGeometry(5.45, 5.45);
    arrowGeo.rotateX(-Math.PI / 2);
    this.arrowRingMat = new THREE.MeshBasicMaterial({
      map: this.textures.getDirectionArrowTexture(1),
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      toneMapped: false,
    });
    this.arrowRingMesh = new THREE.Mesh(arrowGeo, this.arrowRingMat);
    this.arrowRingMesh.position.set(0, 0.025, -0.1);
    this.scene.add(this.arrowRingMesh);

    // Re-render opponent nameplates cleanly once any VibePoly avatar image finishes decoding
    this.textures.setAvatarLoadCallback(() => {
      if (this.displayedView && !this.disposed) {
        const activeId = this.displayedView.turnOrder[this.displayedView.activePlayerIndex] ?? null;
        this.rebuildOpponents(this.displayedView, this.viewerId, activeId);
      }
    });

    // Draw pile (no numeric counter — height naturally signals remaining reserve cards!)
    this.drawPileGroup.position.copy(DRAW_PILE_POS);
    this.scene.add(this.drawPileGroup);

    const hitGeo = new THREE.BoxGeometry(CARD_W + 0.35, 0.9, CARD_H + 0.35);
    this.drawHitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    this.drawHitMesh.position.set(DRAW_PILE_POS.x, 0.4, DRAW_PILE_POS.z);
    this.scene.add(this.drawHitMesh);

    // Discard pile
    this.discardPileGroup.position.copy(DISCARD_PILE_POS);
    this.scene.add(this.discardPileGroup);

    this.scene.add(this.opponentsGroup);
    this.scene.add(this.handGroup);
    this.scene.add(this.fxGroup);

    this.renderer.setSize(w, h);
    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);

    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private createAmbientMotes(): THREE.Points {
    const count = 70;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 7.2 + Math.random() * 7;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.8 + Math.random() * 6.5;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const rg = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    rg.addColorStop(0, 'rgba(255, 232, 175, 0.95)');
    rg.addColorStop(0.4, 'rgba(255, 212, 128, 0.45)');
    rg.addColorStop(1, 'rgba(255, 200, 100, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, size, size);
    const moteTex = new THREE.CanvasTexture(c);
    const mat = new THREE.PointsMaterial({
      map: moteTex,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return new THREE.Points(geo, mat);
  }

  private buildTable(): void {
    const feltGeo = new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.36, 72);
    const feltMat = new THREE.MeshStandardMaterial({
      map: this.textures.getTableFelt(),
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.15,
    });
    const felt = new THREE.Mesh(feltGeo, feltMat);
    felt.position.y = -0.18;
    felt.receiveShadow = true;
    this.scene.add(felt);

    const rimGeo = new THREE.TorusGeometry(TABLE_RADIUS + 0.28, 0.42, 24, 84);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      map: this.textures.getWalnutWood(),
      roughness: 0.4,
      metalness: 0.12,
      envMapIntensity: 0.4,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = 0.02;
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.scene.add(rim);

    const brassGeo = new THREE.TorusGeometry(TABLE_RADIUS - 0.12, 0.06, 14, 84);
    brassGeo.rotateX(Math.PI / 2);
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#e6b85c',
      roughness: 0.24,
      metalness: 0.88,
    });
    const brass = new THREE.Mesh(brassGeo, brassMat);
    brass.position.y = 0.04;
    this.scene.add(brass);

    const apronGeo = new THREE.CylinderGeometry(TABLE_RADIUS + 0.1, TABLE_RADIUS - 0.4, 1.2, 48);
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#2c1b12',
      roughness: 0.7,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -0.9;
    this.scene.add(apron);
  }

  /**
   * Builds a true rounded-corner 3D card group with zero rectangular edges
   * and ultra-vibrant un-washed MeshBasicMaterial faces.
   */
  private createRoundedCard(
    card: UnoCard | null,
    faceUp: boolean,
    opts?: { dimmed?: boolean; halo?: boolean }
  ): { group: THREE.Group; hitMesh: THREE.Mesh; haloMesh: THREE.Mesh | null } {
    const group = new THREE.Group();

    const core = new THREE.Mesh(this.cardCoreGeo, this.coreMat);
    core.castShadow = true;
    core.receiveShadow = true;
    group.add(core);

    const topMat =
      faceUp && card
        ? new THREE.MeshBasicMaterial({
            map: this.textures.getCardFace(card),
            transparent: true,
            alphaTest: 0.05,
            toneMapped: false,
            color: opts?.dimmed ? '#cfd4df' : '#ffffff',
          })
        : this.backFaceMat;

    const topMesh = new THREE.Mesh(this.cardFaceGeo, topMat);
    topMesh.position.y = CARD_D / 2 + 0.0012;
    group.add(topMesh);

    const botMesh = new THREE.Mesh(this.cardFaceGeo, this.backFaceMat);
    botMesh.rotation.x = Math.PI;
    botMesh.position.y = -(CARD_D / 2 + 0.0012);
    group.add(botMesh);

    let haloMesh: THREE.Mesh | null = null;
    if (opts?.halo) {
      haloMesh = new THREE.Mesh(this.cardHaloGeo, this.haloMat);
      haloMesh.position.y = -(CARD_D / 2 + 0.004);
      group.add(haloMesh);
    }

    return { group, hitMesh: topMesh, haloMesh };
  }

  private isSharedGeo(geo: THREE.BufferGeometry): boolean {
    return geo === this.cardCoreGeo || geo === this.cardFaceGeo || geo === this.cardHaloGeo;
  }

  private isSharedMat(mat: THREE.Material): boolean {
    return mat === this.coreMat || mat === this.backFaceMat || mat === this.haloMat;
  }

  private disposeObjectTree(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (Array.isArray(child.material)) {
          for (const m of child.material) {
            if (!this.isSharedMat(m)) m.dispose();
          }
        } else if (!this.isSharedMat(child.material)) {
          child.material.dispose();
        }
        if (!this.isSharedGeo(child.geometry)) {
          child.geometry.dispose();
        }
      } else if (child instanceof THREE.Sprite) {
        child.material.dispose();
      }
    });
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      this.disposeObjectTree(child);
    }
  }

  setSelectedWildCard(cardId: string | null): void {
    this.selectedWildCardId = cardId;
    if (this.displayedView) {
      this.rebuildHand(this.displayedView, cardId);
    }
  }

  enqueueStep(step: UnoQueuedStep, viewerId: string): void {
    this.viewerId = viewerId;

    if (!this.displayedView) {
      this.displayedView = step.view;
      step.onStart?.();
      this.adjustCameraForPlayerCount(step.view.players.length);
      this.applyViewNow(step.view, viewerId);
      if (step.events.some((e) => e.kind === 'start')) {
        this.activeStep = step;
        const dealTotal = this.spawnOpeningDeal(step.view, 1.0);
        this.isMyTurn = false;
        this.canDrawNow = false;
        this.stepTimer = 0;
        this.stepDuration = dealTotal;
        return;
      }
      if (step.view.phase === 'playing') {
        this.spawnShockwave(new THREE.Vector3(0, 0.05, -0.1), UNO_3D_COLOR_HEX[step.view.activeColor], 3.4, 0.6);
      }
      step.onComplete?.();
      return;
    }

    if (
      step.view.stateVersion === this.displayedView.stateVersion &&
      this.animQueue.length === 0 &&
      !this.activeStep
    ) {
      return;
    }

    this.animQueue.push(step);
    if (!this.activeStep) {
      this.startNextQueuedStep();
    }
  }

  private adjustCameraForPlayerCount(totalPlayers: number): void {
    const aspect = this.camera.aspect || 1.4;
    const narrowExtra = aspect < 1.25 ? 1.5 : 0;
    if (totalPlayers >= 7) {
      this.defaultCamPos.set(0, 7.2 + narrowExtra * 0.5, 11.4 + narrowExtra);
      this.defaultCamTarget.set(0, 0.55, 0.05);
    } else if (totalPlayers >= 5) {
      this.defaultCamPos.set(0, 6.5 + narrowExtra * 0.4, 10.2 + narrowExtra * 0.8);
      this.defaultCamTarget.set(0, 0.55, 0.15);
    } else {
      this.defaultCamPos.set(0, 6.0, 9.4);
      this.defaultCamTarget.set(0, 0.55, 0.25);
    }
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultCamTarget);
    this.controls.update();
  }

  private setTargetActiveColor(hex: string): void {
    this.targetGlowColor.set(hex);
    const t = AMBIENT_TINTS[hex];
    if (t) {
      this.targetGroundColor.set(t.ground);
      this.targetRimColor.set(t.rim);
      this.targetSkyTint.set(t.sky);
    }
  }
  private getActorWorldOrigin(playerId?: string): THREE.Vector3 {
    if (!playerId || playerId === this.viewerId) {
      return VIEWER_HAND_ORIGIN.clone();
    }
    return (this.seatPositions.get(playerId) ?? new THREE.Vector3(0, 0.85, -4.4)).clone();
  }

  private spawnShockwave(
    pos: THREE.Vector3,
    colorHex: string,
    maxScale: number,
    duration = 0.55,
    delay = 0
  ): void {
    const geo = new THREE.RingGeometry(0.42, 0.56, 48);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: delay > 0 ? 0 : 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, pos.y + 0.04, pos.z);
    mesh.userData = { delay };
    this.fxGroup.add(mesh);
    this.shockwaves.push({ mesh, elapsed: 0, duration, maxScale });
  }

  private spawnPopSprite(pos: THREE.Vector3, tex: THREE.CanvasTexture, scale = 1.45, duration = 0.68): void {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(pos.x, pos.y + 1.35, pos.z);
    sprite.scale.set(0.2, 0.2, 1);
    sprite.userData = { targetScale: scale };
    this.fxGroup.add(sprite);
    this.popSprites.push({ sprite, elapsed: 0, duration, baseY: pos.y + 1.35 });
  }

  private spawnFlyingCard(
    card: UnoCard | null,
    faceUp: boolean,
    start: THREE.Vector3,
    end: THREE.Vector3,
    delay: number,
    duration: number,
    arcHeight: number,
    spinY = 0
  ): void {
    const { group } = this.createRoundedCard(card, faceUp);
    group.position.copy(start);
    group.scale.set(0.84, 0.84, 0.84);
    group.visible = delay <= 0;
    this.fxGroup.add(group);
    this.flyingCards.push({
      obj: group,
      start,
      end,
      startRot: new THREE.Euler(faceUp ? Math.PI * 0.28 : 0, 0, 0),
      endRot: new THREE.Euler(0, spinY, 0),
      arcHeight,
      elapsed: 0,
      delay,
      duration,
      spinY,
    });
  }

  private spawnTossedCard(
    card: UnoCard | null,
    faceUp: boolean,
    start: THREE.Vector3,
    landSpot: THREE.Vector3,
    finalEnd: THREE.Vector3,
    delay: number,
    duration: number,
    arcHeight: number,
    spinY = 0
  ): void {
    const { group } = this.createRoundedCard(card, faceUp);
    group.position.copy(start);
    group.scale.set(0.86, 0.86, 0.86);
    group.visible = delay <= 0;
    this.fxGroup.add(group);
    this.flyingCards.push({
      obj: group,
      start,
      mid: landSpot,
      end: finalEnd,
      startRot: new THREE.Euler(faceUp ? Math.PI * 0.26 : 0, (Math.random() - 0.5) * 0.5, 0),
      endRot: new THREE.Euler(0, spinY, 0),
      arcHeight,
      elapsed: 0,
      delay,
      duration,
      slideFraction: 0.32,
      spinY,
    });
  }

  /** Plays a crisp riffle shuffle animation at the draw pile position. */
  private spawnShuffleAnimation(baseDelay: number, speedMult: number): number {
    const left = DRAW_PILE_POS.clone().add(new THREE.Vector3(-0.78, 0.24, 0));
    const right = DRAW_PILE_POS.clone().add(new THREE.Vector3(0.78, 0.24, 0));
    const center = DRAW_PILE_POS.clone().add(new THREE.Vector3(0, 0.34, 0));
    const cardCount = 8;
    const stagger = 0.055 / speedMult;
    const dur = 0.28 / speedMult;
    for (let i = 0; i < cardCount; i++) {
      const from = i % 2 === 0 ? left : right;
      this.spawnFlyingCard(
        null,
        false,
        from.clone().add(new THREE.Vector3(0, (i % 4) * 0.03, 0)),
        center.clone().add(new THREE.Vector3(0, i * 0.015, 0)),
        baseDelay + i * stagger,
        dur,
        0.55,
        (i % 2 === 0 ? -1 : 1) * 0.16
      );
    }
    this.spawnPopSprite(
      new THREE.Vector3(DRAW_PILE_POS.x, 0.3, DRAW_PILE_POS.z),
      this.textures.getVfxBadge('SHUFFLE!', '#f59e0b', '#111318', '#fff7d6'),
      1.5,
      0.72 / speedMult
    );
    return baseDelay + (cardCount - 1) * stagger + dur;
  }

  /** Plays a sweeping round-robin deal to every seat + starter flip! */
  private spawnOpeningDeal(view: UnoClientView, speedMult: number): number {
    const shuffleEnd = this.spawnShuffleAnimation(0, speedMult);
    const dealStart = shuffleEnd + 0.08 / speedMult;
    const seats = view.turnOrder.length > 0 ? view.turnOrder : view.players.map((p) => p.id);
    const roundsToShow = Math.max(2, Math.min(4, Math.floor(18 / Math.max(2, seats.length))));
    const stagger = 0.05 / speedMult;
    const flyDur = 0.28 / speedMult;
    let idx = 0;
    for (let r = 0; r < roundsToShow; r++) {
      for (const pid of seats) {
        const dest = this.getActorWorldOrigin(pid);
        this.spawnFlyingCard(
          null,
          false,
          new THREE.Vector3(DRAW_PILE_POS.x, 0.36, DRAW_PILE_POS.z),
          dest,
          dealStart + idx * stagger,
          flyDur,
          0.95,
          (Math.random() - 0.5) * 0.28
        );
        idx++;
      }
    }
    const dealEnd = dealStart + Math.max(0, idx - 1) * stagger + flyDur;
    if (view.topDiscard) {
      this.spawnTossedCard(
        view.topDiscard,
        true,
        new THREE.Vector3(DRAW_PILE_POS.x, 0.4, DRAW_PILE_POS.z),
        new THREE.Vector3(0.42, 0.22, -0.05),
        new THREE.Vector3(DISCARD_PILE_POS.x, 0.14, DISCARD_PILE_POS.z),
        dealEnd + 0.04 / speedMult,
        0.42 / speedMult,
        1.15,
        (Math.random() - 0.5) * 0.25
      );
      this.spawnShockwave(
        DISCARD_PILE_POS,
        UNO_3D_COLOR_HEX[view.activeColor],
        3.6,
        0.55 / speedMult,
        dealEnd + 0.32 / speedMult
      );
      return dealEnd + 0.46 / speedMult;
    }
    return dealEnd + 0.1;
  }

  /** Plays a prism 4-color burst for Wild / Wild +4 cards. */
  private spawnWildPrismBurst(delay: number, speedMult: number): void {
    const colors = [
      UNO_3D_COLOR_HEX.red,
      UNO_3D_COLOR_HEX.yellow,
      UNO_3D_COLOR_HEX.green,
      UNO_3D_COLOR_HEX.blue,
    ];
    colors.forEach((hex, idx) => {
      this.spawnShockwave(
        DISCARD_PILE_POS,
        hex,
        3.2 + idx * 0.65,
        0.56 / speedMult,
        delay + idx * (0.055 / speedMult)
      );
    });
  }

  private spawnReshuffleRibbon(speedMult: number): number {
    const count = 6;
    const stagger = 0.05 / speedMult;
    const flyDur = 0.32 / speedMult;
    for (let i = 0; i < count; i++) {
      this.spawnFlyingCard(
        null,
        false,
        DISCARD_PILE_POS.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.12, (Math.random() - 0.5) * 0.2)),
        DRAW_PILE_POS.clone().add(new THREE.Vector3(0, 0.22 + i * 0.02, 0)),
        i * stagger,
        flyDur,
        1.05,
        Math.PI * (i % 2 === 0 ? 0.5 : -0.5)
      );
    }
    return this.spawnShuffleAnimation((count - 1) * stagger + flyDur * 0.7, speedMult);
  }

  private startNextQueuedStep(): void {
    const step = this.animQueue.shift();
    if (!step || !this.displayedView) {
      this.activeStep = null;
      return;
    }

    this.activeStep = step;
    step.onStart?.();

    const prev = this.displayedView;
    const next = step.view;
    const speedMult = this.animQueue.length >= 2 ? 1.5 : 1.0;

    let maxDur = 0.18;
    const topChanged =
      next.topDiscard?.id && next.topDiscard.id !== prev.topDiscard?.id;

    // Opening round: full shuffle + round-robin deal + starter flip!
    if (step.events.some((e) => e.kind === 'start')) {
      this.applyViewNow(next, this.viewerId);
      const dealTotal = this.spawnOpeningDeal(next, speedMult);
      this.setTargetActiveColor(UNO_3D_COLOR_HEX[next.activeColor]);
      this.isMyTurn = false;
      this.canDrawNow = false;
      this.stepTimer = 0;
      this.stepDuration = dealTotal;
      return;
    }

    if (next.direction !== prev.direction) {
      this.currentDirection = next.direction;
      this.arrowRingMat.map = this.textures.getDirectionArrowTexture(next.direction);
      this.arrowRingMat.needsUpdate = true;
      this.arrowSpinBoost = 8.2;
      this.spawnShockwave(
        new THREE.Vector3(0, 0.05, -0.1),
        UNO_3D_COLOR_HEX[next.activeColor],
        5.2,
        0.65 / speedMult
      );
      this.spawnShockwave(
        new THREE.Vector3(0, 0.06, -0.1),
        '#ffffff',
        3.6,
        0.48 / speedMult,
        0.08 / speedMult
      );
      this.spawnPopSprite(
        new THREE.Vector3(0, 0.4, -0.1),
        this.textures.getVfxBadge('REVERSE!', UNO_3D_COLOR_HEX[next.activeColor]),
        1.75,
        0.78 / speedMult
      );
      maxDur = Math.max(maxDur, 0.78 / speedMult);
    }

    let playCardLandsAt = 0;
    let reshuffleEndAt = 0;

    for (const ev of step.events) {
      if (ev.kind === 'reshuffle') {
        reshuffleEndAt = this.spawnReshuffleRibbon(speedMult);
        maxDur = Math.max(maxDur, reshuffleEndAt + 0.12 / speedMult);
      }
    }

    for (const ev of step.events) {
      if (
        (ev.kind === 'play' ||
          ev.kind === 'skip' ||
          ev.kind === 'reverse' ||
          ev.kind === 'draw2' ||
          ev.kind === 'wild' ||
          ev.kind === 'wild4' ||
          ev.kind === 'stack') &&
        topChanged &&
        next.topDiscard
      ) {
        const origin = this.getActorWorldOrigin(ev.actorId);
        // Toss card slightly short of center along the throw vector, then slide smoothly to stack!
        const dir = new THREE.Vector3().subVectors(DISCARD_PILE_POS, origin);
        dir.y = 0;
        const dist = Math.max(0.1, dir.length());
        dir.normalize();
        const landOffset = Math.min(1.15, dist * 0.28);
        const landSpot = new THREE.Vector3(
          DISCARD_PILE_POS.x - dir.x * landOffset + (Math.random() - 0.5) * 0.22,
          0.08,
          DISCARD_PILE_POS.z - dir.z * landOffset + (Math.random() - 0.5) * 0.22
        );
        const dest = new THREE.Vector3(
          DISCARD_PILE_POS.x + (Math.random() - 0.5) * 0.14,
          0.12 + Math.min(8, next.recentDiscards.length) * (CARD_D + 0.006),
          DISCARD_PILE_POS.z + (Math.random() - 0.5) * 0.14
        );
        const flyDur = 0.5 / speedMult;
        this.spawnTossedCard(
          next.topDiscard,
          true,
          origin,
          landSpot,
          dest,
          0,
          flyDur,
          1.35,
          (Math.random() - 0.5) * 0.65
        );
        playCardLandsAt = flyDur * 0.86;
        maxDur = Math.max(maxDur, flyDur + 0.16 / speedMult);

        if (ev.kind === 'wild') {
          this.spawnWildPrismBurst(playCardLandsAt * 0.85, speedMult);
          this.spawnPopSprite(
            new THREE.Vector3(DISCARD_PILE_POS.x, 0.4, DISCARD_PILE_POS.z),
            this.textures.getVfxBadge(next.activeColor.toUpperCase(), UNO_3D_COLOR_HEX[next.activeColor]),
            1.65,
            0.78 / speedMult
          );
          this.cameraShake = 0.11;
        } else if (ev.kind === 'wild4') {
          this.spawnWildPrismBurst(playCardLandsAt * 0.85, speedMult);
          this.spawnPopSprite(
            new THREE.Vector3(DISCARD_PILE_POS.x, 0.45, DISCARD_PILE_POS.z),
            this.textures.getVfxBadge(`+${ev.amount ?? 4}!`, '#111318', '#ffd200', '#ff3b45'),
            2.05,
            0.85 / speedMult
          );
          this.cameraShake = 0.16;
        } else if (ev.kind === 'draw2' || ev.kind === 'stack') {
          this.spawnShockwave(DISCARD_PILE_POS, UNO_3D_COLOR_HEX[next.activeColor], 3.8, 0.5 / speedMult, playCardLandsAt * 0.85);
          this.spawnShockwave(DISCARD_PILE_POS, '#ffffff', 2.4, 0.38 / speedMult, playCardLandsAt * 0.95);
          this.spawnPopSprite(
            new THREE.Vector3(DISCARD_PILE_POS.x, 0.42, DISCARD_PILE_POS.z),
            this.textures.getVfxBadge(`+${ev.amount ?? 2}!`, '#e81123', '#ffffff', '#ffd200'),
            1.8,
            0.76 / speedMult
          );
          this.cameraShake = 0.12;
        } else if (next.activeColor !== prev.activeColor) {
          this.spawnShockwave(
            new THREE.Vector3(0, 0.05, -0.1),
            UNO_3D_COLOR_HEX[next.activeColor],
            4.2,
            0.52 / speedMult,
            playCardLandsAt * 0.85
          );
        }

        if (ev.kind === 'skip' && ev.targetId) {
          const skipPos = this.getActorWorldOrigin(ev.targetId);
          this.spawnPopSprite(skipPos, this.textures.getSkipBurstTexture(), 1.6, 0.76 / speedMult);
          this.spawnShockwave(new THREE.Vector3(skipPos.x, 0.08, skipPos.z), '#ff2d38', 2.0, 0.52 / speedMult);
          this.seatShakes.push({ playerId: ev.targetId, elapsed: 0, duration: 0.42 / speedMult });
          maxDur = Math.max(maxDur, 0.78 / speedMult);
        }
      }

      if (
        ev.kind === 'draw' ||
        ev.kind === 'catch' ||
        ev.kind === 'power_penalty' ||
        ev.kind === 'challenge_win' ||
        ev.kind === 'challenge_fail'
      ) {
        const recipientId =
          ev.kind === 'draw' || ev.kind === 'power_penalty' || ev.kind === 'challenge_fail'
            ? ev.actorId
            : ev.targetId;
        const dest = this.getActorWorldOrigin(recipientId);
        const drawCount = Math.min(8, Math.max(1, ev.amount ?? 1));
        const stagger = 0.085 / speedMult;
        const flyDur = 0.34 / speedMult;
        const baseDelay = Math.max(
          reshuffleEndAt > 0 ? reshuffleEndAt + 0.06 / speedMult : 0,
          playCardLandsAt > 0 ? playCardLandsAt + 0.1 / speedMult : 0
        );
        for (let i = 0; i < drawCount; i++) {
          this.spawnFlyingCard(
            null,
            false,
            new THREE.Vector3(DRAW_PILE_POS.x, 0.38, DRAW_PILE_POS.z),
            dest,
            baseDelay + i * stagger,
            flyDur,
            1.2 + (i % 2) * 0.22,
            (Math.random() - 0.5) * 0.25
          );
        }
        if (ev.kind === 'catch' && recipientId) {
          this.spawnPopSprite(dest, this.textures.getVfxBadge('CAUGHT!', '#e81123'), 1.7, 0.78 / speedMult);
          this.seatShakes.push({ playerId: recipientId, elapsed: 0, duration: 0.4 / speedMult });
        } else if (ev.kind === 'power_penalty' && recipientId) {
          this.spawnPopSprite(dest, this.textures.getVfxBadge('NO POWER! +2', '#f59e0b', '#111318'), 1.85, 0.82 / speedMult);
          this.seatShakes.push({ playerId: recipientId, elapsed: 0, duration: 0.4 / speedMult });
        }
        maxDur = Math.max(
          maxDur,
          baseDelay + (drawCount - 1) * stagger + flyDur + 0.14 / speedMult
        );
        if (drawCount >= 2) {
          this.cameraShake = Math.max(this.cameraShake, 0.08);
        }
      }

      if (ev.kind === 'uno') {
        const pos = this.getActorWorldOrigin(ev.actorId);
        this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), '#ffd200', 2.4, 0.62 / speedMult);
        this.spawnPopSprite(pos, this.textures.getVfxBadge('UNO!', '#ffd200', '#111318', '#e81123'), 1.9, 0.82 / speedMult);
        maxDur = Math.max(maxDur, 0.56 / speedMult);
      }
    }

    if (topChanged && step.events.length === 0 && next.topDiscard) {
      const flyDur = 0.42 / speedMult;
      this.spawnTossedCard(
        next.topDiscard,
        true,
        new THREE.Vector3(0, 1.35, -3.5),
        new THREE.Vector3(0.55, 0.08, -0.8),
        DISCARD_PILE_POS.clone().setY(0.18),
        0,
        flyDur,
        1.25,
        0
      );
      maxDur = Math.max(maxDur, flyDur + 0.1);
    }

    this.setTargetActiveColor(UNO_3D_COLOR_HEX[next.activeColor]);
    this.isMyTurn = false;
    this.canDrawNow = false;
    this.stepTimer = 0;
    this.stepDuration = maxDur;
  }

  private finishActiveStep(): void {
    const step = this.activeStep;
    this.activeStep = null;
    if (!step) return;

    this.displayedView = step.view;
    this.discardImpactBounce = 1;
    this.applyViewNow(step.view, this.viewerId);
    step.onComplete?.();

    if (this.animQueue.length > 0) {
      this.startNextQueuedStep();
    }
  }

  private applyViewNow(view: UnoClientView, viewerId: string): void {
    this.currentDirection = view.direction;
    this.arrowRingMat.map = this.textures.getDirectionArrowTexture(view.direction);
    this.arrowRingMat.needsUpdate = true;
    this.setTargetActiveColor(UNO_3D_COLOR_HEX[view.activeColor]);

    const activeId = view.turnOrder[view.activePlayerIndex] ?? null;
    this.isMyTurn = view.phase === 'playing' && activeId === viewerId && !this.activeStep;
    this.canDrawNow = this.isMyTurn && !view.drawnCardId;

    this.rebuildDrawPile(view.drawCount);
    this.rebuildDiscardPile(view.recentDiscards);
    this.rebuildOpponents(view, viewerId, activeId);
    this.rebuildHand(view, this.selectedWildCardId);
  }

  private rebuildDrawPile(drawCount: number): void {
    this.clearGroup(this.drawPileGroup);
    const layers = Math.min(20, Math.max(0, Math.ceil(drawCount / 3)));
    for (let i = 0; i < layers; i++) {
      const { group } = this.createRoundedCard(null, false);
      group.position.set(
        Math.sin(i * 1.7) * 0.008,
        i * (CARD_D + 0.004),
        Math.cos(i * 2.3) * 0.008
      );
      group.rotation.y = Math.sin(i * 1.1) * 0.02;
      this.drawPileGroup.add(group);
    }
  }

  private rebuildDiscardPile(discards: UnoCard[]): void {
    this.clearGroup(this.discardPileGroup);
    // Smart auto-tidy: keep only top 4 cards loosely angled; buried cards square neatly into a tight stack!
    const shown = discards.slice(-8);
    shown.forEach((card, idx) => {
      let h = 0;
      for (let i = 0; i < card.id.length; i++) h = (h * 31 + card.id.charCodeAt(i)) | 0;
      const distFromTop = shown.length - 1 - idx;
      const messyFactor = distFromTop < 3 ? 1 : 0.18;
      const yaw = ((h % 100) / 100 - 0.5) * 0.42 * messyFactor;
      const ox = (((h >> 4) % 100) / 100 - 0.5) * 0.14 * messyFactor;
      const oz = (((h >> 8) % 100) / 100 - 0.5) * 0.14 * messyFactor;

      const { group } = this.createRoundedCard(card, true);
      group.position.set(ox, idx * (CARD_D + 0.006), oz);
      group.rotation.y = yaw;
      this.discardPileGroup.add(group);
    });
  }

  private rebuildOpponents(
    view: UnoClientView,
    viewerId: string,
    activePlayerId: string | null
  ): void {
    this.clearGroup(this.opponentsGroup);
    this.seatPositions.clear();
    this.opponentSeats.clear();

    const order = view.turnOrder.length > 0 ? view.turnOrder : view.players.map((p) => p.id);
    const myIdx = order.indexOf(viewerId);
    const orderedIds =
      myIdx === -1 ? order : [...order.slice(myIdx + 1), ...order.slice(0, myIdx)];
    const opponents = orderedIds
      .map((id) => view.players.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== viewerId));

    const n = opponents.length;
    if (n === 0) return;

    // Wide arc around the entire round table so 6–8 players NEVER pile into a wall!
    const arcRadius = n >= 6 ? 4.95 : n >= 4 ? 4.6 : 4.0;
    const minAngle =
      n === 1 ? Math.PI : n === 2 ? Math.PI * 0.78 : n <= 4 ? Math.PI * 0.62 : Math.PI * 0.5;
    const maxAngle =
      n === 1 ? Math.PI : n === 2 ? Math.PI * 1.22 : n <= 4 ? Math.PI * 1.38 : Math.PI * 1.5;

    const cardScale = n >= 6 ? 0.54 : n >= 4 ? 0.64 : 0.74;
    const maxVisibleCards = n >= 6 ? 5 : n >= 4 ? 7 : 9;
    const fanHalfSpan = n >= 6 ? 0.42 : n >= 4 ? 0.68 : 0.92;
    const plateScaleX = n >= 6 ? 1.56 : n >= 4 ? 1.88 : 2.2;
    const plateScaleY = plateScaleX * (98 / 340);
    const plateYBase = n >= 6 ? 1.28 : 1.58;
    const coasterR = n >= 6 ? 0.64 : 0.84;

    opponents.forEach((opp, idx) => {
      const angle =
        n === 1 ? Math.PI : minAngle + (idx / (n - 1)) * (maxAngle - minAngle);
      const sx = Math.sin(angle) * arcRadius;
      const sz = Math.cos(angle) * arcRadius - 0.1;

      this.seatPositions.set(opp.id, new THREE.Vector3(sx, 0.72, sz));

      const seat = new THREE.Group();
      seat.position.set(sx, 0, sz);
      seat.lookAt(0, 0, -0.1);

      const isActive = opp.id === activePlayerId && view.phase === 'playing';
      const isCatchable = opp.id === view.unoCatchTargetId;
      const unoState: 'none' | 'uno' | 'catch' = isCatchable
        ? 'catch'
        : opp.handCount === 1 && opp.saidUno
          ? 'uno'
          : 'none';

      // Inlaid seat mat coaster
      const coasterGeo = new THREE.CircleGeometry(coasterR, 32);
      coasterGeo.rotateX(-Math.PI / 2);
      const coasterMat = new THREE.MeshBasicMaterial({
        color: isCatchable ? '#ff3b45' : isActive ? '#ffd200' : opp.accentColor,
        transparent: true,
        opacity: isActive || isCatchable ? 0.36 : 0.14,
        side: THREE.DoubleSide,
      });
      const coaster = new THREE.Mesh(coasterGeo, coasterMat);
      coaster.position.set(0, 0.025, 0);
      seat.add(coaster);

      const ringGeo = new THREE.RingGeometry(
        coasterR - 0.02,
        isActive || isCatchable ? coasterR + 0.14 : coasterR + 0.04,
        32
      );
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: isCatchable ? '#ff3b45' : isActive ? '#ffd200' : opp.accentColor,
        transparent: true,
        opacity: isActive || isCatchable ? 0.95 : 0.52,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0.03, 0);
      seat.add(ring);

      // Compact separated fanned hand of rounded card-backs
      const shownCount = Math.min(maxVisibleCards, opp.handCount);
      for (let c = 0; c < shownCount; c++) {
        const t = shownCount === 1 ? 0 : (c / (shownCount - 1)) * 2 - 1;
        const { group: cardGroup } = this.createRoundedCard(null, false);
        cardGroup.scale.set(cardScale, cardScale, cardScale);
        cardGroup.position.set(
          t * Math.min(fanHalfSpan, shownCount * 0.1),
          0.44 * (cardScale / 0.64) - Math.abs(t) * 0.04,
          c * 0.01
        );
        cardGroup.rotation.order = 'YXZ';
        cardGroup.rotation.x = Math.PI / 2 - 0.24;
        cardGroup.rotation.z = -t * 0.2;
        seat.add(cardGroup);
      }

      // Floating nameplate with subtle vertical stagger in 7–8P to guarantee zero overlap
      const scoreText = view.rules.scoreTarget > 0 ? `${opp.score}p` : '';
      const plateTex = this.textures.getNameplate(
        opp.name,
        opp.handCount,
        opp.accentColor,
        isActive,
        unoState,
        scoreText,
        opp.isBot,
        opp.avatarDataUrl
      );
      const spriteMat = new THREE.SpriteMaterial({
        map: plateTex,
        transparent: true,
        depthTest: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(plateScaleX, plateScaleY, 1);
      const staggerY = n >= 6 && idx % 2 === 1 ? 0.34 : 0;
      sprite.position.set(0, plateYBase + staggerY, 0.06);
      seat.add(sprite);

      this.opponentSeats.set(opp.id, seat);
      this.opponentsGroup.add(seat);
    });
  }

  private rebuildHand(view: UnoClientView, selectedWildCardId: string | null): void {
    this.clearGroup(this.handGroup);
    this.handEntries = [];

    const cards = view.myHand;
    const n = cards.length;
    if (n === 0) return;

    // Natural human-held overlapping fan radiating from a palm pivot below center!
    // Left-to-right overlap keeps every card's top-left index fully visible while staying compact.
    const maxAngleSpan = Math.min(0.92, Math.max(0.18, (n - 1) * 0.105));
    const fanRadius = 5.4;
    const pivotY = -3.72;

    cards.forEach((card, idx) => {
      const playable =
        this.isMyTurn &&
        (!view.drawnCardId || card.id === view.drawnCardId) &&
        canPlayCard(
          card,
          view.topDiscard,
          view.activeColor,
          view.pendingDraw,
          view.pendingDrawSource,
          view.rules,
          n
        );
      const selected = card.id === selectedWildCardId;

      const t = n === 1 ? 0 : (idx / (n - 1)) * 2 - 1;
      const angle = t * (maxAngleSpan / 2); // negative = left, positive = right
      const x = Math.sin(angle) * fanRadius;
      const archY = Math.cos(angle) * fanRadius + pivotY;
      const lift = selected ? 0.38 : playable ? 0.22 : 0;
      const zDepth = 4.18 + idx * 0.085 + (selected ? 0.18 : 0);

      const { group, hitMesh, haloMesh } = this.createRoundedCard(card, true, {
        dimmed: this.isMyTurn && !playable,
        halo: playable || selected,
      });
      group.scale.set(0.86, 0.86, 0.86);
      group.position.set(x, archY + lift, zDepth);

      group.rotation.order = 'YXZ';
      group.rotation.x = Math.PI * 0.31;
      group.rotation.y = -angle * 0.1;
      group.rotation.z = -angle * 0.5;

      this.handGroup.add(group);
      this.handEntries.push({
        card,
        group,
        hitMesh,
        haloMesh,
        basePos: group.position.clone(),
        baseAngle: angle,
        playable,
        selected,
      });
    });
  }

  private updateRaycast(): void {
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hitMeshes = this.handEntries.map((e) => e.hitMesh);
    const hits = this.raycaster.intersectObjects(hitMeshes, false);
    if (hits.length > 0) {
      const entry = this.handEntries.find((e) => e.hitMesh === hits[0].object);
      this.hoveredCardId = entry ? entry.card.id : null;
      this.hoveredDraw = false;
      this.renderer.domElement.style.cursor =
        entry?.playable && !this.activeStep ? 'pointer' : 'default';
      return;
    }

    this.hoveredCardId = null;
    if (this.canDrawNow && !this.activeStep) {
      const drawHits = this.raycaster.intersectObject(this.drawHitMesh, false);
      if (drawHits.length > 0) {
        this.hoveredDraw = true;
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }
    }

    this.hoveredDraw = false;
    this.renderer.domElement.style.cursor = 'grab';
  }

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.updateRaycast();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activeStep) return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) return;

    this.handlePointerMove(e);
    if (this.hoveredCardId) {
      const entry = this.handEntries.find((h) => h.card.id === this.hoveredCardId);
      if (entry?.playable) {
        this.callbacks.onPlayCard(entry.card);
        return;
      }
    }
    if (this.hoveredDraw && this.canDrawNow) {
      this.callbacks.onDrawCard();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLContextLost?.();
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w < 640 ? 55 : 44;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsedTotal += dt;

    if (this.activeStep) {
      this.stepTimer += dt;
      if (this.stepTimer >= this.stepDuration && this.flyingCards.length === 0) {
        this.finishActiveStep();
      }
    }

    // Dynamic ambient lighting smoothly tracks active color!
    this.glowRingMat.color.lerp(this.targetGlowColor, dt * 7);
    this.arrowRingMat.color.lerp(this.targetGlowColor, dt * 7);
    this.centerLight.color.lerp(this.targetGlowColor, dt * 5);
    this.hemiLight.groundColor.lerp(this.targetGroundColor, dt * 3.5);
    this.rimLight.color.lerp(this.targetRimColor, dt * 3.5);
    this.skyMat.color.lerp(this.targetSkyTint, dt * 2.5);

    // True flat Y-axis rotation on tabletop
    this.arrowSpinBoost = THREE.MathUtils.lerp(this.arrowSpinBoost, 0, dt * 3.5);
    this.arrowRingMesh.rotation.y -= this.currentDirection * dt * (0.42 + this.arrowSpinBoost);

    this.motes.rotation.y += dt * 0.03;

    if (this.discardImpactBounce > 0.001) {
      this.discardImpactBounce = Math.max(0, this.discardImpactBounce - dt * 5);
      const b = 1 + Math.sin(this.discardImpactBounce * Math.PI) * 0.09;
      this.discardPileGroup.scale.set(b, 1, b);
    } else {
      this.discardPileGroup.scale.set(1, 1, 1);
    }

    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const fc = this.flyingCards[i];
      if (fc.delay > 0) {
        fc.delay -= dt;
        if (fc.delay <= 0) fc.obj.visible = true;
        continue;
      }
      fc.elapsed += dt;
      const rawT = Math.min(1, fc.elapsed / fc.duration);

      if (fc.mid && fc.slideFraction && fc.slideFraction > 0) {
        const airPortion = 1 - fc.slideFraction;
        if (rawT < airPortion) {
          const at = rawT / airPortion;
          const et = easeInOutQuad(at);
          fc.obj.position.lerpVectors(fc.start, fc.mid, et);
          fc.obj.position.y += Math.sin(at * Math.PI) * fc.arcHeight;
          fc.obj.rotation.x = THREE.MathUtils.lerp(fc.startRot.x, 0, easeOutCubic(at));
          fc.obj.rotation.y =
            THREE.MathUtils.lerp(fc.startRot.y, fc.endRot.y + 0.3, et) +
            fc.spinY * Math.sin(at * Math.PI);
          fc.obj.rotation.z = THREE.MathUtils.lerp(fc.startRot.z, 0, at);
        } else {
          // Friction slide along the felt surface toward final stack spot!
          const st = easeOutCubic((rawT - airPortion) / fc.slideFraction);
          fc.obj.position.lerpVectors(fc.mid, fc.end, st);
          fc.obj.rotation.x = 0;
          fc.obj.rotation.y = THREE.MathUtils.lerp(fc.endRot.y + 0.3, fc.endRot.y, st);
          fc.obj.rotation.z = 0;
        }
      } else {
        const t = easeInOutQuad(rawT);
        fc.obj.position.lerpVectors(fc.start, fc.end, t);
        fc.obj.position.y += Math.sin(rawT * Math.PI) * fc.arcHeight;
        fc.obj.rotation.x = THREE.MathUtils.lerp(fc.startRot.x, fc.endRot.x, easeOutCubic(rawT));
        fc.obj.rotation.y =
          THREE.MathUtils.lerp(fc.startRot.y, fc.endRot.y, t) + fc.spinY * Math.sin(rawT * Math.PI);
        fc.obj.rotation.z = THREE.MathUtils.lerp(fc.startRot.z, fc.endRot.z, t);
      }

      if (rawT >= 1) {
        this.fxGroup.remove(fc.obj);
        this.disposeObjectTree(fc.obj);
        this.flyingCards.splice(i, 1);
      }
    }

    // Recoil shake on skipped/penalized seats
    for (let i = this.seatShakes.length - 1; i >= 0; i--) {
      const sh = this.seatShakes[i];
      sh.elapsed += dt;
      const seat = this.opponentSeats.get(sh.playerId);
      const t = Math.min(1, sh.elapsed / sh.duration);
      if (seat) {
        seat.rotation.z = Math.sin(t * Math.PI * 5) * (1 - t) * 0.14;
      }
      if (t >= 1) {
        if (seat) seat.rotation.z = 0;
        this.seatShakes.splice(i, 1);
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      const delay = (sw.mesh.userData.delay as number) || 0;
      if (delay > 0) {
        sw.mesh.userData.delay = delay - dt;
        continue;
      }
      sw.elapsed += dt;
      const t = Math.min(1, sw.elapsed / sw.duration);
      const s = 0.5 + easeOutCubic(t) * sw.maxScale;
      sw.mesh.scale.set(s, 1, s);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      if (t >= 1) {
        this.fxGroup.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.MeshBasicMaterial).dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.popSprites.length - 1; i >= 0; i--) {
      const ps = this.popSprites[i];
      ps.elapsed += dt;
      const t = Math.min(1, ps.elapsed / ps.duration);
      const targetS = (ps.sprite.userData.targetScale as number) || 1.45;
      const s = t < 0.25 ? easeOutCubic(t / 0.25) * targetS : targetS * (1 + (t - 0.25) * 0.16);
      ps.sprite.scale.set(s, s, 1);
      ps.sprite.position.y = ps.baseY + t * 0.42;
      ps.sprite.material.opacity = t > 0.6 ? (1 - t) / 0.4 : 1;
      if (t >= 1) {
        this.fxGroup.remove(ps.sprite);
        ps.sprite.material.dispose();
        this.popSprites.splice(i, 1);
      }
    }

    const drawTargetY = this.hoveredDraw && this.canDrawNow && !this.activeStep ? 0.16 : 0.02;
    this.drawPileGroup.position.y = THREE.MathUtils.lerp(
      this.drawPileGroup.position.y,
      drawTargetY,
      dt * 12
    );

    // Natural radial hover pull-out along the fan angle so you can inspect overlapping cards cleanly!
    this.haloMat.opacity = 0.72 + Math.sin(this.elapsedTotal * 5) * 0.22;
    for (let i = 0; i < this.handEntries.length; i++) {
      const entry = this.handEntries[i];
      const hovered = entry.card.id === this.hoveredCardId && !this.activeStep;
      const idleBob =
        entry.playable && !this.activeStep ? Math.sin(this.elapsedTotal * 3 + i * 0.5) * 0.03 : 0;
      const pull = hovered ? (entry.playable ? 0.5 : 0.32) : 0;
      const targetX = entry.basePos.x + Math.sin(entry.baseAngle) * pull * 0.45;
      const targetY = entry.basePos.y + idleBob + Math.cos(entry.baseAngle) * pull;
      const targetZ = entry.basePos.z + (hovered ? 0.14 : 0);
      const targetScale = hovered || entry.selected ? 0.98 : 0.86;
      entry.group.position.x = THREE.MathUtils.lerp(entry.group.position.x, targetX, dt * 14);
      entry.group.position.y = THREE.MathUtils.lerp(entry.group.position.y, targetY, dt * 14);
      entry.group.position.z = THREE.MathUtils.lerp(entry.group.position.z, targetZ, dt * 14);
      const s = THREE.MathUtils.lerp(entry.group.scale.x, targetScale, dt * 14);
      entry.group.scale.set(s, s, s);
    }

    if (this.cameraShake > 0.002) {
      this.controls.target.x = this.defaultCamTarget.x + (Math.random() - 0.5) * this.cameraShake;
      this.controls.target.y =
        this.defaultCamTarget.y + (Math.random() - 0.5) * this.cameraShake * 0.5;
      this.cameraShake = THREE.MathUtils.lerp(this.cameraShake, 0, dt * 10);
    } else {
      this.controls.target.lerp(this.defaultCamTarget, dt * 8);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  resetCamera(): void {
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultCamTarget);
    this.controls.update();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObs.disconnect();
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.clearGroup(this.drawPileGroup);
    this.clearGroup(this.discardPileGroup);
    this.clearGroup(this.opponentsGroup);
    this.clearGroup(this.handGroup);
    this.clearGroup(this.fxGroup);
    this.cardCoreGeo.dispose();
    this.cardFaceGeo.dispose();
    this.cardHaloGeo.dispose();
    this.coreMat.dispose();
    this.backFaceMat.dispose();
    this.haloMat.dispose();
    this.glowRingMat.dispose();
    this.arrowRingMat.dispose();
    this.textures.dispose();
    this.controls.dispose();
    this.envTarget.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
