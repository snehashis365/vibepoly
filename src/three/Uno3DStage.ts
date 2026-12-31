import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { canPlayCard } from '../uno/deck';
import type { UnoCard, UnoClientView, UnoLogEvent } from '../uno/types';
import { UNO_3D_COLOR_HEX, UnoTextureCache } from './unoTextures';

const CARD_W = 0.96;
const CARD_H = 1.44;
const CARD_D = 0.022;
const TABLE_RADIUS = 5.65;
const DRAW_PILE_POS = new THREE.Vector3(-1.02, 0.02, -0.15);
const DISCARD_PILE_POS = new THREE.Vector3(1.02, 0.02, -0.15);
const VIEWER_HAND_ORIGIN = new THREE.Vector3(0, 1.5, 4.75);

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

interface HandCardMesh {
  card: UnoCard;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  playable: boolean;
  selected: boolean;
}

interface FlyingCardAnim {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  startRot: THREE.Euler;
  endRot: THREE.Euler;
  arcHeight: number;
  elapsed: number;
  delay: number;
  duration: number;
  flipMidway: boolean;
  spinY: number;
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

export class Uno3DStage {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget;
  private textures = new UnoTextureCache();
  private cardGeo: THREE.BoxGeometry;
  private edgeMat: THREE.MeshStandardMaterial;
  private backMat: THREE.MeshStandardMaterial;

  private drawPileGroup = new THREE.Group();
  private drawCountSprite: THREE.Sprite;
  private drawHitMesh: THREE.Mesh;
  private discardPileGroup = new THREE.Group();
  private opponentsGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private glowRingMat: THREE.MeshBasicMaterial;
  private arrowRingMesh: THREE.Mesh;
  private arrowRingMat: THREE.MeshBasicMaterial;
  private centerLight: THREE.PointLight;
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

  private displayedView: UnoClientView | null = null;
  private viewerId = '';
  private animQueue: UnoQueuedStep[] = [];
  private activeStep: UnoQueuedStep | null = null;
  private flyingCards: FlyingCardAnim[] = [];
  private shockwaves: ShockwaveAnim[] = [];
  private popSprites: PopSpriteAnim[] = [];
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
    this.renderer.toneMappingExposure = 0.96;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1c243d');
    this.scene.fog = new THREE.Fog('#1e2236', 16, 36);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(w < 640 ? 52 : 42, w / h, 0.2, 70);
    this.camera.position.set(0, 5.45, 8.35);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.48, -0.1);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 14.5;
    this.controls.minPolarAngle = 0.34;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minAzimuthAngle = -Math.PI * 0.35;
    this.controls.maxAzimuthAngle = Math.PI * 0.35;
    this.controls.enablePan = false;
    this.controls.update();

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.35;

    // Warm lounge lighting dome
    const skyGeo = new THREE.SphereGeometry(32, 32, 24);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.textures.getRoomBackdrop(),
      side: THREE.BackSide,
      fog: false,
      toneMapped: false,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Ambient golden floating dust motes for living warmth
    this.motes = this.createAmbientMotes();
    this.scene.add(this.motes);

    // Warm overhead pendant light + gentle cool rim
    const hemi = new THREE.HemisphereLight('#ffe9c8', '#1f2b3f', 0.68);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff0d6', 1.35);
    key.position.set(4, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 26;
    const d = 8.5;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0006;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#8ac4ff', 0.65);
    rim.position.set(-6, 6, -8);
    this.scene.add(rim);

    // Dynamic center glow light reacting to active color
    this.centerLight = new THREE.PointLight(UNO_3D_COLOR_HEX.red, 1.5, 9, 1.6);
    this.centerLight.position.set(0, 1.8, 0);
    this.scene.add(this.centerLight);

    // Shared card geometry & vibrant un-washed materials
    this.cardGeo = new THREE.BoxGeometry(CARD_W, CARD_D, CARD_H);
    this.edgeMat = new THREE.MeshStandardMaterial({
      color: '#f2f4f8',
      roughness: 0.6,
      metalness: 0.0,
      envMapIntensity: 0.08,
    });
    this.backMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCardBack(),
      roughness: 0.45,
      metalness: 0.0,
      envMapIntensity: 0.05,
      toneMapped: false,
    });

    this.buildTable();

    // Glowing active-color inlaid ring
    const ringGeo = new THREE.RingGeometry(2.05, 2.22, 72);
    ringGeo.rotateX(-Math.PI / 2);
    this.glowRingMat = new THREE.MeshBasicMaterial({
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const glowRing = new THREE.Mesh(ringGeo, this.glowRingMat);
    glowRing.position.set(0, 0.02, -0.15);
    this.scene.add(glowRing);

    // Rotating direction arrows ring — FLAT on XZ plane, rotated around Y axis!
    const arrowGeo = new THREE.PlaneGeometry(5.2, 5.2);
    arrowGeo.rotateX(-Math.PI / 2);
    this.arrowRingMat = new THREE.MeshBasicMaterial({
      map: this.textures.getDirectionArrowTexture(1),
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      toneMapped: false,
    });
    this.arrowRingMesh = new THREE.Mesh(arrowGeo, this.arrowRingMat);
    this.arrowRingMesh.position.set(0, 0.024, -0.15);
    this.scene.add(this.arrowRingMesh);

    // Draw pile & floating count badge
    this.drawPileGroup.position.copy(DRAW_PILE_POS);
    this.scene.add(this.drawPileGroup);

    const badgeMat = new THREE.SpriteMaterial({
      map: this.textures.getDrawCountBadge(0),
      transparent: true,
      depthTest: false,
    });
    this.drawCountSprite = new THREE.Sprite(badgeMat);
    this.drawCountSprite.scale.set(0.95, 0.47, 1);
    this.drawCountSprite.position.set(DRAW_PILE_POS.x, 1.0, DRAW_PILE_POS.z + 0.9);
    this.scene.add(this.drawCountSprite);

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
      const r = 6.5 + Math.random() * 7;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.8 + Math.random() * 6.5;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#ffdf9e',
      size: 0.14,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return new THREE.Points(geo, mat);
  }

  private buildTable(): void {
    // Jewel sapphire-teal felt surface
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

    // Warm walnut wood rail
    const rimGeo = new THREE.TorusGeometry(TABLE_RADIUS + 0.28, 0.42, 24, 80);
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

    // Brushed gold inlay trim
    const brassGeo = new THREE.TorusGeometry(TABLE_RADIUS - 0.12, 0.06, 14, 80);
    brassGeo.rotateX(Math.PI / 2);
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#e6b85c',
      roughness: 0.24,
      metalness: 0.88,
    });
    const brass = new THREE.Mesh(brassGeo, brassMat);
    brass.position.y = 0.04;
    this.scene.add(brass);

    // Warm wooden table pedestal apron subtly seen beneath the rim
    const apronGeo = new THREE.CylinderGeometry(TABLE_RADIUS + 0.1, TABLE_RADIUS - 0.4, 1.2, 48);
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#2c1b12',
      roughness: 0.7,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -0.9;
    this.scene.add(apron);
  }

  private createCardMesh(card: UnoCard | null, faceUp: boolean, dimmed = false): THREE.Mesh {
    const faceMat = card
      ? new THREE.MeshStandardMaterial({
          map: this.textures.getCardFace(card),
          roughness: 0.48,
          metalness: 0.0,
          envMapIntensity: 0.05,
          toneMapped: false,
          color: dimmed ? '#8b93a6' : '#ffffff',
        })
      : this.backMat;

    const materials = faceUp
      ? [this.edgeMat, this.edgeMat, faceMat, this.backMat, this.edgeMat, this.edgeMat]
      : [this.edgeMat, this.edgeMat, this.backMat, faceMat, this.edgeMat, this.edgeMat];

    const mesh = new THREE.Mesh(this.cardGeo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private disposeMeshMaterials(mesh: THREE.Mesh): void {
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (m !== this.edgeMat && m !== this.backMat) m.dispose();
      }
    } else if (mesh.material !== this.edgeMat && mesh.material !== this.backMat) {
      mesh.material.dispose();
    }
    if (mesh.geometry !== this.cardGeo) {
      mesh.geometry.dispose();
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if (child instanceof THREE.Mesh) {
        this.disposeMeshMaterials(child);
      } else if (child instanceof THREE.Sprite) {
        child.material.dispose();
      } else if (child instanceof THREE.Group) {
        this.clearGroup(child);
      }
    }
  }

  setSelectedWildCard(cardId: string | null): void {
    this.selectedWildCardId = cardId;
    if (this.displayedView) {
      this.rebuildHand(this.displayedView, cardId);
    }
  }

  /** Enqueues a state transition so every animation finishes cleanly before the next starts. */
  enqueueStep(step: UnoQueuedStep, viewerId: string): void {
    this.viewerId = viewerId;

    // First snapshot renders immediately with a subtle deal entrance
    if (!this.displayedView) {
      this.displayedView = step.view;
      step.onStart?.();
      this.applyViewNow(step.view, viewerId);
      if (step.view.phase === 'playing') {
        this.spawnShockwave(new THREE.Vector3(0, 0.05, -0.15), UNO_3D_COLOR_HEX[step.view.activeColor], 3.4, 0.65);
      }
      step.onComplete?.();
      return;
    }

    // Drop duplicate state versions
    if (step.view.stateVersion === this.displayedView.stateVersion && this.animQueue.length === 0 && !this.activeStep) {
      return;
    }

    this.animQueue.push(step);
    if (!this.activeStep) {
      this.startNextQueuedStep();
    }
  }

  private getActorWorldOrigin(playerId?: string): THREE.Vector3 {
    if (!playerId || playerId === this.viewerId) {
      return VIEWER_HAND_ORIGIN.clone();
    }
    return (this.seatPositions.get(playerId) ?? new THREE.Vector3(0, 0.85, -3.9)).clone();
  }

  private spawnShockwave(pos: THREE.Vector3, colorHex: string, maxScale: number, duration = 0.55): void {
    const geo = new THREE.RingGeometry(0.42, 0.56, 48);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, pos.y + 0.04, pos.z);
    this.fxGroup.add(mesh);
    this.shockwaves.push({ mesh, elapsed: 0, duration, maxScale });
  }

  private spawnPopSprite(pos: THREE.Vector3, tex: THREE.CanvasTexture, scale = 1.65, duration = 0.72): void {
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
    const mesh = this.createCardMesh(card, faceUp);
    mesh.position.copy(start);
    mesh.visible = delay <= 0;
    this.fxGroup.add(mesh);
    const startRot = new THREE.Euler(faceUp ? Math.PI * 0.28 : 0, 0, 0);
    const endRot = new THREE.Euler(0, spinY, 0);
    this.flyingCards.push({
      mesh,
      start,
      end,
      startRot,
      endRot,
      arcHeight,
      elapsed: 0,
      delay,
      duration,
      flipMidway: card !== null && !faceUp,
      spinY,
    });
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
    const speedMult = this.animQueue.length >= 2 ? 1.45 : 1.0;

    let maxDur = 0.2;
    const topChanged =
      next.topDiscard?.id && next.topDiscard.id !== prev.topDiscard?.id;

    // 1. Update direction texture + spin burst if Reverse played
    if (next.direction !== prev.direction) {
      this.currentDirection = next.direction;
      this.arrowRingMat.map = this.textures.getDirectionArrowTexture(next.direction);
      this.arrowRingMat.needsUpdate = true;
      this.arrowSpinBoost = 6.5;
      this.spawnShockwave(new THREE.Vector3(0, 0.05, -0.15), UNO_3D_COLOR_HEX[next.activeColor], 4.8, 0.65 / speedMult);
      maxDur = Math.max(maxDur, 0.68 / speedMult);
    }

    // 2. React to events in this step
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
        const dest = new THREE.Vector3(
          DISCARD_PILE_POS.x,
          0.16 + Math.min(6, next.recentDiscards.length) * (CARD_D + 0.008),
          DISCARD_PILE_POS.z
        );
        const flyDur = 0.42 / speedMult;
        this.spawnFlyingCard(
          next.topDiscard,
          true,
          origin,
          dest,
          0,
          flyDur,
          1.7,
          (Math.random() - 0.5) * 0.32
        );
        maxDur = Math.max(maxDur, flyDur + 0.16 / speedMult);

        if (ev.kind === 'wild' || ev.kind === 'wild4') {
          this.spawnShockwave(DISCARD_PILE_POS, UNO_3D_COLOR_HEX[next.activeColor], 4.6, 0.62 / speedMult);
          this.cameraShake = 0.12;
        } else if (ev.kind === 'draw2' || ev.kind === 'stack') {
          this.spawnShockwave(DISCARD_PILE_POS, UNO_3D_COLOR_HEX[next.activeColor], 3.4, 0.48 / speedMult);
          this.cameraShake = 0.09;
        }

        if (ev.kind === 'skip' && ev.targetId) {
          const skipPos = this.getActorWorldOrigin(ev.targetId);
          this.spawnPopSprite(skipPos, this.textures.getSkipBurstTexture(), 1.55, 0.72 / speedMult);
          maxDur = Math.max(maxDur, 0.72 / speedMult);
        }
      }

      if (ev.kind === 'draw' || ev.kind === 'catch' || ev.kind === 'challenge_win' || ev.kind === 'challenge_fail') {
        const recipientId = ev.kind === 'draw' ? ev.actorId : ev.kind === 'challenge_fail' ? ev.actorId : ev.targetId;
        const dest = this.getActorWorldOrigin(recipientId);
        const drawCount = Math.min(6, Math.max(1, ev.amount ?? 1));
        const stagger = 0.09 / speedMult;
        const flyDur = 0.36 / speedMult;
        for (let i = 0; i < drawCount; i++) {
          this.spawnFlyingCard(
            null,
            false,
            new THREE.Vector3(DRAW_PILE_POS.x, 0.38, DRAW_PILE_POS.z),
            dest,
            i * stagger,
            flyDur,
            1.2 + (i % 2) * 0.25,
            (Math.random() - 0.5) * 0.25
          );
        }
        maxDur = Math.max(maxDur, (drawCount - 1) * stagger + flyDur + 0.12 / speedMult);
        if (drawCount >= 2) {
          this.cameraShake = 0.08;
        }
      }

      if (ev.kind === 'uno') {
        const pos = this.getActorWorldOrigin(ev.actorId);
        this.spawnShockwave(new THREE.Vector3(pos.x, 0.08, pos.z), '#ffd200', 2.4, 0.6 / speedMult);
        maxDur = Math.max(maxDur, 0.45 / speedMult);
      }

      if (ev.kind === 'start') {
        this.spawnShockwave(new THREE.Vector3(0, 0.05, -0.15), UNO_3D_COLOR_HEX[next.activeColor], 5.2, 0.65 / speedMult);
        maxDur = Math.max(maxDur, 0.55 / speedMult);
      }
    }

    // If top changed without event metadata, still smoothly animate the card
    if (topChanged && step.events.length === 0 && next.topDiscard) {
      const flyDur = 0.38 / speedMult;
      this.spawnFlyingCard(
        next.topDiscard,
        true,
        new THREE.Vector3(0, 1.4, -3.5),
        DISCARD_PILE_POS.clone().setY(0.18),
        0,
        flyDur,
        1.5,
        0
      );
      maxDur = Math.max(maxDur, flyDur + 0.1);
    }

    // Immediately update active-color target glow so it feels responsive
    this.targetGlowColor.set(UNO_3D_COLOR_HEX[next.activeColor]);

    // Lock interaction while mid-animation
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
    this.targetGlowColor.set(UNO_3D_COLOR_HEX[view.activeColor]);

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
      const mesh = this.createCardMesh(null, false);
      mesh.position.set(
        Math.sin(i * 1.7) * 0.01,
        i * (CARD_D + 0.004),
        Math.cos(i * 2.3) * 0.01
      );
      mesh.rotation.y = Math.sin(i * 1.1) * 0.025;
      this.drawPileGroup.add(mesh);
    }
    this.drawCountSprite.material.map = this.textures.getDrawCountBadge(drawCount);
    this.drawCountSprite.material.needsUpdate = true;
  }

  private rebuildDiscardPile(discards: UnoCard[]): void {
    this.clearGroup(this.discardPileGroup);
    const shown = discards.slice(-6);
    shown.forEach((card, idx) => {
      let h = 0;
      for (let i = 0; i < card.id.length; i++) h = (h * 31 + card.id.charCodeAt(i)) | 0;
      const yaw = ((h % 100) / 100 - 0.5) * 0.36;
      const ox = (((h >> 4) % 100) / 100 - 0.5) * 0.12;
      const oz = (((h >> 8) % 100) / 100 - 0.5) * 0.12;

      const mesh = this.createCardMesh(card, true);
      mesh.position.set(ox, idx * (CARD_D + 0.008), oz);
      mesh.rotation.y = idx === shown.length - 1 ? yaw * 0.45 : yaw;
      this.discardPileGroup.add(mesh);
    });
  }

  private rebuildOpponents(
    view: UnoClientView,
    viewerId: string,
    activePlayerId: string | null
  ): void {
    this.clearGroup(this.opponentsGroup);
    this.seatPositions.clear();

    const order = view.turnOrder.length > 0 ? view.turnOrder : view.players.map((p) => p.id);
    const myIdx = order.indexOf(viewerId);
    const orderedIds =
      myIdx === -1 ? order : [...order.slice(myIdx + 1), ...order.slice(0, myIdx)];
    const opponents = orderedIds
      .map((id) => view.players.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== viewerId));

    const n = opponents.length;
    if (n === 0) return;

    // Intimate semicircular arc right across the table so everyone feels close!
    const arcRadius = n <= 3 ? 3.85 : 4.25;
    const minAngle = n === 1 ? Math.PI : n === 2 ? Math.PI * 0.78 : Math.PI * 0.62;
    const maxAngle = n === 1 ? Math.PI : n === 2 ? Math.PI * 1.22 : Math.PI * 1.38;

    opponents.forEach((opp, idx) => {
      const angle =
        n === 1 ? Math.PI : minAngle + (idx / (n - 1)) * (maxAngle - minAngle);
      const sx = Math.sin(angle) * arcRadius;
      const sz = Math.cos(angle) * arcRadius - 0.15;

      this.seatPositions.set(opp.id, new THREE.Vector3(sx, 0.85, sz));

      const seat = new THREE.Group();
      seat.position.set(sx, 0, sz);
      seat.lookAt(0, 0, -0.15);

      const isActive = opp.id === activePlayerId && view.phase === 'playing';
      const isCatchable = opp.id === view.unoCatchTargetId;
      const unoState: 'none' | 'uno' | 'catch' = isCatchable
        ? 'catch'
        : opp.handCount === 1 && opp.saidUno
          ? 'uno'
          : 'none';

      // Subtle inlaid seat mat coaster with accent ring
      const coasterGeo = new THREE.CircleGeometry(0.88, 32);
      coasterGeo.rotateX(-Math.PI / 2);
      const coasterMat = new THREE.MeshBasicMaterial({
        color: isCatchable ? '#ff3b45' : isActive ? '#ffd200' : opp.accentColor,
        transparent: true,
        opacity: isActive || isCatchable ? 0.34 : 0.12,
        side: THREE.DoubleSide,
      });
      const coaster = new THREE.Mesh(coasterGeo, coasterMat);
      coaster.position.set(0, 0.025, 0);
      seat.add(coaster);

      const ringGeo = new THREE.RingGeometry(0.86, isActive || isCatchable ? 1.02 : 0.92, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: isCatchable ? '#ff3b45' : isActive ? '#ffd200' : opp.accentColor,
        transparent: true,
        opacity: isActive || isCatchable ? 0.92 : 0.48,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0.03, 0);
      seat.add(ring);

      // 3D fanned card-backs held upright as if sitting across the table
      const shownCount = Math.min(9, opp.handCount);
      for (let c = 0; c < shownCount; c++) {
        const t = shownCount === 1 ? 0 : (c / (shownCount - 1)) * 2 - 1;
        const cardMesh = this.createCardMesh(null, false);
        cardMesh.scale.set(0.74, 0.74, 0.74);
        cardMesh.position.set(
          t * Math.min(0.95, shownCount * 0.13),
          0.64 - Math.abs(t) * 0.05,
          c * 0.009
        );
        cardMesh.rotation.order = 'YXZ';
        cardMesh.rotation.x = Math.PI / 2 - 0.24;
        cardMesh.rotation.z = -t * 0.22;
        seat.add(cardMesh);
      }

      // Floating crisp nameplate
      const scoreText = view.rules.scoreTarget > 0 ? `${opp.score}p` : '';
      const plateTex = this.textures.getNameplate(
        opp.name,
        opp.handCount,
        opp.accentColor,
        isActive,
        unoState,
        scoreText,
        opp.isBot
      );
      const spriteMat = new THREE.SpriteMaterial({
        map: plateTex,
        transparent: true,
        depthTest: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(2.25, 0.65, 1);
      sprite.position.set(0, 1.72, 0.08);
      seat.add(sprite);

      this.opponentsGroup.add(seat);
    });
  }

  private rebuildHand(view: UnoClientView, selectedWildCardId: string | null): void {
    this.clearGroup(this.handGroup);
    this.handEntries = [];

    const cards = view.myHand;
    const n = cards.length;
    if (n === 0) return;

    const maxSpread = Math.min(7.6, Math.max(1.8, n * 0.78));
    const curveRadius = 9.5;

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
          view.rules
        );
      const selected = card.id === selectedWildCardId;

      const t = n === 1 ? 0 : (idx / (n - 1)) * 2 - 1;
      const x = t * (maxSpread / 2);
      const zCurve = 4.35 + (1 - Math.cos(t * 0.55)) * curveRadius * 0.14;
      const liftY = selected ? 1.88 : playable ? 1.56 : 1.32;
      const zDepth = zCurve + idx * 0.014;

      const mesh = this.createCardMesh(card, true, this.isMyTurn && !playable);
      mesh.scale.set(0.95, 0.95, 0.95);
      mesh.position.set(x, liftY, zDepth);

      mesh.rotation.order = 'YXZ';
      mesh.rotation.x = Math.PI * 0.34;
      mesh.rotation.y = -t * 0.18;
      mesh.rotation.z = -t * 0.1;

      this.handGroup.add(mesh);
      this.handEntries.push({
        card,
        mesh,
        basePos: mesh.position.clone(),
        playable,
        selected,
      });
    });
  }

  private updateRaycast(): void {
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const handMeshes = this.handEntries.map((e) => e.mesh);
    const hits = this.raycaster.intersectObjects(handMeshes, false);
    if (hits.length > 0) {
      const entry = this.handEntries.find((e) => e.mesh === hits[0].object);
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
    this.camera.fov = w < 640 ? 52 : 42;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsedTotal += dt;

    // Step queue progression (wait until current animation completes!)
    if (this.activeStep) {
      this.stepTimer += dt;
      if (this.stepTimer >= this.stepDuration && this.flyingCards.length === 0) {
        this.finishActiveStep();
      }
    }

    // Smoothly lerp active color glow & center table light
    this.glowRingMat.color.lerp(this.targetGlowColor, dt * 7);
    this.arrowRingMat.color.lerp(this.targetGlowColor, dt * 7);
    this.centerLight.color.lerp(this.targetGlowColor, dt * 6);

    // Fixed Y-axis rotation: spins flat along the felt surface!
    this.arrowSpinBoost = THREE.MathUtils.lerp(this.arrowSpinBoost, 0, dt * 3.5);
    const spinSpeed = 0.42 + this.arrowSpinBoost;
    this.arrowRingMesh.rotation.y -= this.currentDirection * dt * spinSpeed;

    // Subtle breathing motes
    this.motes.rotation.y += dt * 0.03;

    // Discard pile landing squash/bounce
    if (this.discardImpactBounce > 0.001) {
      this.discardImpactBounce = Math.max(0, this.discardImpactBounce - dt * 5);
      const b = 1 + Math.sin(this.discardImpactBounce * Math.PI) * 0.09;
      this.discardPileGroup.scale.set(b, 1, b);
    } else {
      this.discardPileGroup.scale.set(1, 1, 1);
    }

    // Animate flying cards along parabolic arcs
    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const fc = this.flyingCards[i];
      if (fc.delay > 0) {
        fc.delay -= dt;
        if (fc.delay <= 0) fc.mesh.visible = true;
        continue;
      }
      fc.elapsed += dt;
      const rawT = Math.min(1, fc.elapsed / fc.duration);
      const t = easeInOutQuad(rawT);

      fc.mesh.position.lerpVectors(fc.start, fc.end, t);
      fc.mesh.position.y += Math.sin(rawT * Math.PI) * fc.arcHeight;

      fc.mesh.rotation.x = THREE.MathUtils.lerp(fc.startRot.x, fc.endRot.x, easeOutCubic(rawT));
      fc.mesh.rotation.y = THREE.MathUtils.lerp(fc.startRot.y, fc.endRot.y, t) + fc.spinY * Math.sin(rawT * Math.PI);
      fc.mesh.rotation.z = THREE.MathUtils.lerp(fc.startRot.z, fc.endRot.z, t);

      if (rawT >= 1) {
        this.fxGroup.remove(fc.mesh);
        this.disposeMeshMaterials(fc.mesh);
        this.flyingCards.splice(i, 1);
      }
    }

    // Animate shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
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

    // Animate pop sprites (Skip / etc.)
    for (let i = this.popSprites.length - 1; i >= 0; i--) {
      const ps = this.popSprites[i];
      ps.elapsed += dt;
      const t = Math.min(1, ps.elapsed / ps.duration);
      const targetS = (ps.sprite.userData.targetScale as number) || 1.5;
      const s = t < 0.25 ? easeOutCubic(t / 0.25) * targetS : targetS * (1 + (t - 0.25) * 0.18);
      ps.sprite.scale.set(s, s, 1);
      ps.sprite.position.y = ps.baseY + t * 0.45;
      ps.sprite.material.opacity = t > 0.6 ? (1 - t) / 0.4 : 1;
      if (t >= 1) {
        this.fxGroup.remove(ps.sprite);
        ps.sprite.material.dispose();
        this.popSprites.splice(i, 1);
      }
    }

    // Smooth draw pile hover lift
    const drawTargetY = this.hoveredDraw && this.canDrawNow && !this.activeStep ? 0.16 : 0.02;
    this.drawPileGroup.position.y = THREE.MathUtils.lerp(
      this.drawPileGroup.position.y,
      drawTargetY,
      dt * 12
    );

    // Subtle idle float & hover lift on playable cards
    for (let i = 0; i < this.handEntries.length; i++) {
      const entry = this.handEntries[i];
      const hovered = entry.card.id === this.hoveredCardId && entry.playable && !this.activeStep;
      const idleBob = entry.playable && !this.activeStep ? Math.sin(this.elapsedTotal * 3 + i * 0.5) * 0.035 : 0;
      const targetY = entry.basePos.y + idleBob + (hovered ? 0.44 : 0);
      const targetScale = hovered || entry.selected ? 1.08 : 0.95;
      entry.mesh.position.y = THREE.MathUtils.lerp(entry.mesh.position.y, targetY, dt * 14);
      const s = THREE.MathUtils.lerp(entry.mesh.scale.x, targetScale, dt * 14);
      entry.mesh.scale.set(s, s, s);
    }

    // Subtle camera impact shake
    if (this.cameraShake > 0.002) {
      this.controls.target.x = (Math.random() - 0.5) * this.cameraShake;
      this.controls.target.y = 0.48 + (Math.random() - 0.5) * this.cameraShake * 0.6;
      this.cameraShake = THREE.MathUtils.lerp(this.cameraShake, 0, dt * 10);
    } else {
      this.controls.target.x = THREE.MathUtils.lerp(this.controls.target.x, 0, dt * 8);
      this.controls.target.y = THREE.MathUtils.lerp(this.controls.target.y, 0.48, dt * 8);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  resetCamera(): void {
    this.camera.position.set(0, 5.45, 8.35);
    this.controls.target.set(0, 0.48, -0.1);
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
    this.cardGeo.dispose();
    this.edgeMat.dispose();
    this.backMat.dispose();
    this.glowRingMat.dispose();
    this.arrowRingMat.dispose();
    this.drawCountSprite.material.dispose();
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
