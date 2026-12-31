import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getBoardSpaceFooter } from '../game/rules';
import type { CameraPreset, GameEvent, GameState, GraphicsTier, TokenShape } from '../game/types';
import {
  buildCenterBoardTexture,
  buildContactShadowTexture,
  buildTileAtlas,
  getPlayerInitials,
  type TileAtlas,
} from './atlas';
import {
  BOARD_LAYOUT,
  BOARD_SIZE,
  BOARD_TOP_Y,
  computeDiceLandingSpots,
  getTokenSlotPosition,
} from './boardLayout';
import {
  createDiceMesh,
  createPlayerToken,
  createUpgradeGroup,
  getDieTopQuaternion,
  type PlayerTokenHandle,
} from './models';
import { detectSoftwareWebGL, resolveTierSettings, type TierSettings } from './types';

interface StageCallbacks {
  onSelectSpace: (spaceIndex: number) => void;
  onWebGLContextLost?: () => void;
  onMovementComplete?: () => void;
}

interface HopAnimation {
  playerId: string;
  waypoints: Array<{ x: number; z: number }>;
  segmentIndex: number;
  segmentElapsed: number;
  segmentDuration: number;
  startX: number;
  startZ: number;
  segmentStarted: boolean;
  instant: boolean;
}

interface PingAnim {
  x: number;
  z: number;
  color: string;
  elapsed: number;
  duration: number;
}

interface DiceAnim {
  die1: number;
  die2: number;
  elapsed: number;
  duration: number;
  startQ1: THREE.Quaternion;
  startQ2: THREE.Quaternion;
  targetQ1: THREE.Quaternion;
  targetQ2: THREE.Quaternion;
  startPos1: { x: number; z: number };
  startPos2: { x: number; z: number };
  targetPos1: { x: number; z: number };
  targetPos2: { x: number; z: number };
  seedOffset: number;
}

interface CameraGoal {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

interface ParticleState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

// Reusable scratch math objects (zero GC in render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

const PARTICLE_COUNT = 36;
const DICE_ROLL_DURATION = 0.85;
const DICE_SETTLE_PAUSE = 0.25;
const HOP_SEGMENT_DURATION = 0.13;
const TOKEN_REST_SCALE = 1.48;
const TOKEN_ACTIVE_SCALE = 1.6;

export class VibePolyStage {
  private container: HTMLElement;
  private callbacks: StageCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private pmrem: THREE.PMREMGenerator;
  private envMap: THREE.Texture;

  private tileAtlas: TileAtlas;
  private centerTex: THREE.CanvasTexture;
  private shadowTex: THREE.CanvasTexture;
  private tierSettings: TierSettings;
  private isSoftwareGl: boolean;

  private ownerStrips: THREE.Mesh[] = [];
  private ownerFrames: THREE.Mesh[] = [];
  private mortgageOverlays: THREE.Mesh[] = [];
  private debtRings: THREE.Mesh[] = [];
  private upgradeGroups: Array<THREE.Group | null> = new Array(40).fill(null);
  private upgradeLevels: number[] = new Array(40).fill(0);
  private upgradeColors: string[] = new Array(40).fill('');
  private upgradePopScales: number[] = new Array(40).fill(1);
  private proxyMeshes: THREE.Mesh[] = [];
  private hoverRing: THREE.Mesh;
  private selectedRing: THREE.Mesh;
  private selectedSpaceIndex: number | null = null;

  private tokenMeshes = new Map<
    string,
    {
      handle: PlayerTokenHandle;
      group: THREE.Group;
      shape: TokenShape;
      color: string;
      initial: string;
      avatarUrl: string | null;
      activeBlend: number;
    }
  >();
  private dice1Obj: { mesh: THREE.Mesh; dispose: () => void };
  private dice2Obj: { mesh: THREE.Mesh; dispose: () => void };
  private die1Shadow: THREE.Mesh;
  private die2Shadow: THREE.Mesh;
  private dieShadowGeo: THREE.PlaneGeometry;
  private dieShadowMat: THREE.MeshBasicMaterial;
  private diceGroup = new THREE.Group();
  private diceAnim: DiceAnim | null = null;

  private hopQueue: HopAnimation[] = [];
  private hopDelayTimer = 0;
  private pendingFollowCam = false;
  private movementInFlight = false;
  private activeBeacon: THREE.Group;
  private activeBeaconRingMat: THREE.MeshBasicMaterial;
  private activePlayerId: string | null = null;
  private visualActivePlayerId: string | null = null;
  private pingRing: THREE.Mesh;
  private pingAnim: PingAnim | null = null;
  private cameraGoal: CameraGoal | null = null;
  private preAuctionCamera: CameraGoal | null = null;
  private auctionCameraOverridden = false;
  private autoFollowMove = true;
  private autoFollowActive = false;
  private autoFollowOverridden = false;
  private autoFollowReturnTimer = 0;
  private fastMode = false;
  private lastDiceCenter = { x: -3.15, z: 3.95 };
  private wasInAuction = false;
  private activePreset: CameraPreset = 'overview';
  private titleOrbitEnabled = true;
  private titleAngle = 0.6;
  private currentState: GameState | null = null;
  private hoveredSpaceIndex: number | null = null;
  private debtHighlightSet = new Set<number>();
  private heldTokenPositions: Record<string, number> = {};

  // Fixed-capacity pooled particles (zero GC)
  private particles: ParticleState[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particleColor = new THREE.Color();

  private raycaster = new THREE.Raycaster();
  private lastRaycastMs = 0;
  private pointerDownPos = { x: 0, y: 0 };

  private rafId = 0;
  private timeoutId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private lastTickTime = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, requestedTier: GraphicsTier, callbacks: StageCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.tierSettings = resolveTierSettings(requestedTier, this.isSoftwareGl, 8);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0B0F18');
    this.scene.fog = new THREE.FogExp2('#0B0F18', 0.0095);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.5, w / h < 1.1 ? 240 : 160);
    if (w / h < 1.1) {
      const initGoal = this.computePresetGoal('overview');
      this.camera.position.copy(initGoal.position);
      (this.scene.fog as THREE.FogExp2).density = 0.003;
    } else {
      this.camera.position.set(0, 32, 26.5);
    }

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.tierSettings.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // NeutralToneMapping preserves true brand-logo hues while preventing flat white clipping on dice & tiles
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tierSettings.maxDpr));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = this.tierSettings.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = true;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.tierSettings = resolveTierSettings(requestedTier, this.isSoftwareGl, maxAniso);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Studio environment map reflected ONLY on metallic brass trim & glossy player tokens
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;

    const isInitPortrait = w / h < 1.1;
    // Balanced tabletop 3-point lighting: angled warm key, cool sky/shadow hemisphere, crisp silhouette rim
    this.hemiLight = new THREE.HemisphereLight('#DCE8FF', '#1A1822', isInitPortrait ? 0.36 : 0.44);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#FFF4DF', isInitPortrait ? 1.38 : 1.56);
    this.keyLight.position.set(16, 17.5, 13);
    this.keyLight.castShadow = this.tierSettings.shadows;
    this.keyLight.shadow.mapSize.set(this.tierSettings.shadowMapSize, this.tierSettings.shadowMapSize);
    const d = 15;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 62;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight('#93B4E8', 0.56);
    rim.position.set(-18, 12, -16);
    this.scene.add(rim);

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 10;
    this.controls.maxDistance = w / h < 1.1 ? Math.max(48, this.getPortraitFitDistance() * 1.4) : 48;
    this.controls.target.set(0, 0.5, 0);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      // Manual input always wins immediately
      this.cameraGoal = null;
      this.titleOrbitEnabled = false;
      if (this.wasInAuction) {
        this.auctionCameraOverridden = true;
      }
      if (this.autoFollowActive) {
        this.autoFollowOverridden = true;
        this.autoFollowActive = false;
        this.autoFollowReturnTimer = 0;
      }
    });

    // Procedural texture atlases (repaints automatically as real-life internet brand logos load)
    const atlasAniso = isInitPortrait ? Math.min(8, maxAniso) : this.tierSettings.anisotropy;
    this.tileAtlas = buildTileAtlas(
      this.tierSettings.atlasSize,
      atlasAniso,
      () => this.requestRender(),
      isInitPortrait
    );
    this.centerTex = buildCenterBoardTexture(
      this.tierSettings.tier === 'eco' ? 512 : 1024,
      this.tierSettings.anisotropy
    );
    this.shadowTex = buildContactShadowTexture();

    // Build tabletop & board
    this.hoverRing = this.buildBoardAndTable();
    this.selectedRing = this.buildSelectionFrame();
    this.scene.add(this.selectedRing);

    // Active player locator beacon (double high-contrast ground halo under the elevated chess pawn)
    this.activeBeacon = new THREE.Group();
    this.activeBeaconRingMat = new THREE.MeshBasicMaterial({
      color: '#FFD600',
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerHalo = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.72, 32), this.activeBeaconRingMat);
    innerHalo.rotation.x = -Math.PI / 2;
    innerHalo.position.y = 0.036;
    const outerHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 0.92, 32),
      new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outerHalo.rotation.x = -Math.PI / 2;
    outerHalo.position.y = 0.034;
    this.activeBeacon.add(innerHalo, outerHalo);
    this.activeBeacon.visible = false;
    this.scene.add(this.activeBeacon);

    // Expanding sonar blip ring triggered on landing & turn start
    this.pingRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.72, 32),
      new THREE.MeshBasicMaterial({
        color: '#FFD600',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.pingRing.rotation.x = -Math.PI / 2;
    this.pingRing.visible = false;
    this.scene.add(this.pingRing);

    // Dice parked neatly in the open lower-left well with grounded contact shadows
    this.dice1Obj = createDiceMesh();
    this.dice2Obj = createDiceMesh();
    this.dice1Obj.mesh.position.set(-4.0, BOARD_TOP_Y + 0.54, 3.6);
    this.dice2Obj.mesh.position.set(-2.3, BOARD_TOP_Y + 0.54, 4.3);
    this.dice1Obj.mesh.quaternion.copy(getDieTopQuaternion(5, 0.22));
    this.dice2Obj.mesh.quaternion.copy(getDieTopQuaternion(3, -0.35));
    this.dieShadowGeo = new THREE.PlaneGeometry(1.75, 1.75);
    this.dieShadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.die1Shadow = new THREE.Mesh(this.dieShadowGeo, this.dieShadowMat);
    this.die1Shadow.rotation.x = -Math.PI / 2;
    this.die1Shadow.position.set(-4.0, BOARD_TOP_Y + 0.018, 3.6);
    this.die2Shadow = new THREE.Mesh(this.dieShadowGeo, this.dieShadowMat);
    this.die2Shadow.rotation.x = -Math.PI / 2;
    this.die2Shadow.position.set(-2.3, BOARD_TOP_Y + 0.018, 4.3);
    this.diceGroup.add(this.die1Shadow, this.die2Shadow, this.dice1Obj.mesh, this.dice2Obj.mesh);
    this.scene.add(this.diceGroup);

    // Pooled particle burst system
    const pGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const pMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.25 });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, this.particleColor.set('#D4A14A'));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);

    this.raycaster.layers.set(1);

    // Events
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('webglcontextlost', this.handleContextLost);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Start frame
    this.controls.update();
    this.requestRender();
  }

  private buildBoardAndTable(): THREE.Mesh {
    // Deep obsidian tabletop so the mahogany frame, brass trim, and crisp white board pop vividly
    const tableGeo = new THREE.CircleGeometry(72, 48);
    const tableMat = new THREE.MeshStandardMaterial({
      color: '#070B14',
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.0,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.02;
    table.receiveShadow = true;
    this.scene.add(table);

    // Subtle soft board drop shadow on the table
    const boardShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_SIZE + 3.2, BOARD_SIZE + 3.2),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      })
    );
    boardShadow.rotation.x = -Math.PI / 2;
    boardShadow.position.y = 0.0;
    this.scene.add(boardShadow);

    // Rich mahogany-walnut chassis framing the board warmly
    const frameSize = BOARD_SIZE + 1.05;
    const frameGeo = new RoundedBoxGeometry(frameSize, BOARD_TOP_Y + 0.02, frameSize, 2, 0.16);
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#3D2419',
      roughness: 0.5,
      metalness: 0.08,
      envMapIntensity: 0.0,
    });
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.y = BOARD_TOP_Y / 2 - 0.04;
    frame.receiveShadow = true;
    frame.castShadow = true;
    this.scene.add(frame);

    // Gleaming brushed brass perimeter trim inlay (gets full metallic envMap sheen)
    const trimGeo = new THREE.BoxGeometry(BOARD_SIZE + 0.24, 0.06, BOARD_SIZE + 0.24);
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#E5B84B',
      roughness: 0.24,
      metalness: 0.85,
      envMapIntensity: 1.0,
    });
    const trim = new THREE.Mesh(trimGeo, brassMat);
    trim.position.y = BOARD_TOP_Y - 0.03;
    trim.receiveShadow = true;
    this.scene.add(trim);

    // Four small brass corner feet accents
    const footGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.08, 12);
    const halfFrame = frameSize / 2 - 0.12;
    for (const [fx, fz] of [
      [halfFrame, halfFrame],
      [-halfFrame, halfFrame],
      [-halfFrame, -halfFrame],
      [halfFrame, -halfFrame],
    ]) {
      const cap = new THREE.Mesh(footGeo, brassMat);
      cap.position.set(fx, BOARD_TOP_Y - 0.01, fz);
      this.scene.add(cap);
    }

    // Center playing field plane (envMapIntensity: 0 for crisp true mint-sage felt color)
    const centerSize = BOARD_SIZE - 6.0;
    const centerGeo = new THREE.PlaneGeometry(centerSize, centerSize);
    const centerMat = new THREE.MeshStandardMaterial({
      map: this.centerTex,
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.0,
    });
    const centerPlane = new THREE.Mesh(centerGeo, centerMat);
    centerPlane.rotation.x = -Math.PI / 2;
    centerPlane.position.y = BOARD_TOP_Y + 0.005;
    centerPlane.receiveShadow = true;
    this.scene.add(centerPlane);

    // Shared material for all 40 tile tops (envMapIntensity: 0 preserves rich saturated colors!)
    const tileMat = new THREE.MeshStandardMaterial({
      map: this.tileAtlas.texture,
      color: 0xffffff,
      roughness: 0.7,
      metalness: 0.0,
      envMapIntensity: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    const stripGeo = new THREE.BoxGeometry(1.66, 0.08, 0.26);
    const mortMat = new THREE.MeshBasicMaterial({
      color: '#16191F',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const debtMat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });

    for (const tile of BOARD_LAYOUT) {
      // Plane UV-mapped to its atlas cell
      const geo = new THREE.PlaneGeometry(tile.width, tile.depth);
      const rect = this.tileAtlas.getUVRect(tile.index);
      const uv = geo.attributes.uv;
      // Three.js PlaneGeometry vertex order: 0=TL, 1=TR, 2=BL, 3=BR
      uv.setXY(0, rect.u0, rect.v1);
      uv.setXY(1, rect.u1, rect.v1);
      uv.setXY(2, rect.u0, rect.v0);
      uv.setXY(3, rect.u1, rect.v0);
      uv.needsUpdate = true;

      const mesh = new THREE.Mesh(geo, tileMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = tile.rotY;
      mesh.position.set(tile.x, BOARD_TOP_Y + 0.01, tile.z);
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Bold high-contrast ownership bar along the tile's outer edge
      const strip = new THREE.Mesh(
        stripGeo,
        new THREE.MeshStandardMaterial({
          color: '#FF3B30',
          emissive: '#FF3B30',
          emissiveIntensity: 0.28,
          roughness: 0.28,
          metalness: 0.15,
        })
      );
      strip.visible = false;
      strip.position.set(
        tile.x - tile.inwardX * (tile.depth / 2 - 0.12),
        BOARD_TOP_Y + 0.045,
        tile.z - tile.inwardZ * (tile.depth / 2 - 0.12)
      );
      strip.rotation.y = tile.rotY;
      this.scene.add(strip);
      this.ownerStrips.push(strip);

      // Full high-contrast colored owner tint border frame around owned tiles
      const frameShape = new THREE.Shape();
      const hw = tile.width / 2 - 0.02;
      const hd = tile.depth / 2 - 0.02;
      const t = 0.085;
      frameShape.moveTo(-hw, -hd);
      frameShape.lineTo(hw, -hd);
      frameShape.lineTo(hw, hd);
      frameShape.lineTo(-hw, hd);
      frameShape.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-hw + t, -hd + t);
      hole.lineTo(hw - t, -hd + t);
      hole.lineTo(hw - t, hd - t);
      hole.lineTo(-hw + t, hd - t);
      hole.closePath();
      frameShape.holes.push(hole);
      const ownerFrame = new THREE.Mesh(
        new THREE.ShapeGeometry(frameShape),
        new THREE.MeshBasicMaterial({
          color: '#FF3B30',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        })
      );
      ownerFrame.visible = false;
      ownerFrame.rotation.x = -Math.PI / 2;
      ownerFrame.rotation.z = tile.rotY;
      ownerFrame.position.set(tile.x, BOARD_TOP_Y + 0.024, tile.z);
      this.scene.add(ownerFrame);
      this.ownerFrames.push(ownerFrame);

      // Mortgage dimming overlay
      const mort = new THREE.Mesh(new THREE.PlaneGeometry(tile.width - 0.06, tile.depth - 0.06), mortMat);
      mort.visible = false;
      mort.rotation.x = -Math.PI / 2;
      mort.rotation.z = tile.rotY;
      mort.position.set(tile.x, BOARD_TOP_Y + 0.02, tile.z);
      this.scene.add(mort);
      this.mortgageOverlays.push(mort);

      // Debt-helper highlight outline ring
      const ringGeo = new THREE.RingGeometry(
        Math.min(tile.width, tile.depth) * 0.42,
        Math.min(tile.width, tile.depth) * 0.5,
        4
      );
      const debtRing = new THREE.Mesh(ringGeo, debtMat);
      debtRing.visible = false;
      debtRing.rotation.x = -Math.PI / 2;
      debtRing.rotation.z = Math.PI / 4 + tile.rotY;
      debtRing.position.set(tile.x, BOARD_TOP_Y + 0.03, tile.z);
      this.scene.add(debtRing);
      this.debtRings.push(debtRing);

      // Layer-1 invisible proxy box for ultra-fast raycasting
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(tile.width, 0.25, tile.depth), proxyMat);
      proxy.position.set(tile.x, BOARD_TOP_Y + 0.08, tile.z);
      proxy.rotation.y = tile.rotY;
      proxy.userData.spaceIndex = tile.index;
      proxy.layers.set(1);
      this.scene.add(proxy);
      this.proxyMeshes.push(proxy);
    }

    // Hover highlight frame (high-contrast gold tint)
    const hover = new THREE.Mesh(
      new THREE.PlaneGeometry(1.78, 3.0),
      new THREE.MeshBasicMaterial({
        color: '#F5C451',
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    );
    hover.rotation.x = -Math.PI / 2;
    hover.visible = false;
    hover.position.y = BOARD_TOP_Y + 0.028;
    this.scene.add(hover);
    return hover;
  }

  private buildSelectionFrame(): THREE.Mesh {
    const hw = 1.78 / 2;
    const hd = 3.0 / 2;
    const t = 0.095;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hd);
    shape.lineTo(hw, -hd);
    shape.lineTo(hw, hd);
    shape.lineTo(-hw, hd);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-hw + t, -hd + t);
    hole.lineTo(hw - t, -hd + t);
    hole.lineTo(hw - t, hd - t);
    hole.lineTo(-hw + t, hd - t);
    hole.closePath();
    shape.holes.push(hole);
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({
        color: '#FDE047',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = BOARD_TOP_Y + 0.036;
    mesh.visible = false;
    return mesh;
  }

  public setSelectedSpace(spaceIndex: number | null) {
    if (this.selectedSpaceIndex === spaceIndex) return;
    this.selectedSpaceIndex = spaceIndex;
    if (spaceIndex === null || spaceIndex < 0 || spaceIndex >= BOARD_LAYOUT.length) {
      this.selectedRing.visible = false;
    } else {
      const tile = BOARD_LAYOUT[spaceIndex];
      this.selectedRing.visible = true;
      this.selectedRing.position.set(tile.x, BOARD_TOP_Y + 0.036, tile.z);
      this.selectedRing.rotation.z = tile.rotY;
      this.selectedRing.scale.set(tile.width / 1.78, tile.depth / 3.0, 1);
    }
    this.requestRender();
  }

  public setTitleOrbit(enabled: boolean) {
    if (this.titleOrbitEnabled === enabled) return;
    this.titleOrbitEnabled = enabled;
    if (!enabled) {
      this.setCameraPreset('overview');
    } else {
      this.requestRender();
    }
  }

  public setGraphicsTier(requested: GraphicsTier) {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.tierSettings = resolveTierSettings(requested, this.isSoftwareGl, maxAniso);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tierSettings.maxDpr));
    this.renderer.shadowMap.enabled = this.tierSettings.shadows;
    this.keyLight.castShadow = this.tierSettings.shadows;
    this.tileAtlas.texture.anisotropy = this.tierSettings.anisotropy;
    this.tileAtlas.texture.needsUpdate = true;
    this.centerTex.anisotropy = this.tierSettings.anisotropy;
    this.centerTex.needsUpdate = true;
    this.handleResize();
    this.requestRender();
  }

  private getPortraitFitDistance(): number {
    const aspect = Math.max(0.32, this.camera.aspect);
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfTanV = Math.tan(vFovRad / 2);
    const halfTanH = halfTanV * aspect;
    const boardHalfSpan = (BOARD_SIZE + 1.4) / 2;
    const fitDistH = boardHalfSpan / halfTanH;
    const fitDistV = boardHalfSpan / halfTanV;
    return Math.max(fitDistH, fitDistV);
  }

  private computeFollowGoalForPos(wx: number, wz: number, inwardX: number, inwardZ: number): CameraGoal {
    const isPortrait = this.camera.aspect < 1.1;
    const dist = isPortrait ? 17.5 : 11.8;
    const y = isPortrait ? 15.2 : 11.2;
    return {
      position: new THREE.Vector3(wx - inwardX * dist * 0.72, y, wz - inwardZ * dist * 0.72),
      target: new THREE.Vector3(wx * 0.78, BOARD_TOP_Y + 0.4, wz * 0.78),
    };
  }

  private computePresetGoal(preset: CameraPreset): CameraGoal {
    const isPortrait = this.camera.aspect < 1.1;
    if (preset === 'topdown') {
      // Straight overhead Bird's-Eye framing all 40 spaces unobstructed
      const baseY = 42;
      const y = isPortrait ? Math.max(baseY, this.getPortraitFitDistance() * 1.08) : baseY;
      const zBias = isPortrait ? -0.6 : 0.4;
      return {
        position: new THREE.Vector3(0, y, zBias + 0.4),
        target: new THREE.Vector3(0, 0.4, zBias),
      };
    }
    if (preset === 'dice') {
      const { x, z } = this.lastDiceCenter;
      return {
        position: new THREE.Vector3(x + 0.6, isPortrait ? 15.5 : 12.2, z + (isPortrait ? 10.5 : 8.8)),
        target: new THREE.Vector3(x, BOARD_TOP_Y + 0.35, z),
      };
    }
    if (preset === 'follow' && this.currentState) {
      const activeId = this.currentState.turnOrder[this.currentState.activePlayerIndex];
      const player = this.currentState.players.find((p) => p.id === activeId);
      if (player) {
        const entry = this.tokenMeshes.get(player.id);
        const tile = BOARD_LAYOUT[player.position];
        const wx = entry ? entry.group.position.x : tile.x;
        const wz = entry ? entry.group.position.z : tile.z;
        // Smooth radial inward direction avoids jarring flips on corner tiles
        const radialLen = Math.hypot(wx, wz);
        const inX = radialLen > 0.5 ? -wx / radialLen : tile.inwardX;
        const inZ = radialLen > 0.5 ? -wz / radialLen : tile.inwardZ;
        return this.computeFollowGoalForPos(wx, wz, inX, inZ);
      }
    }
    // Overview: exact desktop/landscape hero angle; aspect-scaled & HUD-balanced when portrait
    if (isPortrait) {
      const baseLen = Math.hypot(32, 26.5);
      const scale = Math.max(1, (this.getPortraitFitDistance() * 1.15) / baseLen);
      return {
        position: new THREE.Vector3(0, 32 * scale, 26.5 * scale),
        target: new THREE.Vector3(0, 0.2, -0.5),
      };
    }
    return {
      position: new THREE.Vector3(0, 32, 26.5),
      target: new THREE.Vector3(0, 0.2, 0.4),
    };
  }

  public setFastMode(enabled: boolean) {
    this.fastMode = enabled;
  }

  public setAutoFollowMove(enabled: boolean) {
    this.autoFollowMove = enabled;
    if (!enabled && this.autoFollowActive) {
      this.autoFollowActive = false;
      this.autoFollowReturnTimer = 0;
      if (this.activePreset === 'overview' && !this.titleOrbitEnabled) {
        this.cameraGoal = this.computePresetGoal('overview');
      }
    }
    this.requestRender();
  }

  public setCameraPreset(preset: CameraPreset, immediate = false) {
    this.activePreset = preset;
    this.titleOrbitEnabled = false;
    this.preAuctionCamera = null;
    this.autoFollowActive = false;
    this.autoFollowOverridden = false;
    this.autoFollowReturnTimer = 0;
    this.cameraGoal = this.computePresetGoal(preset);
    if (immediate && this.cameraGoal) {
      this.camera.position.copy(this.cameraGoal.position);
      this.controls.target.copy(this.cameraGoal.target);
      this.controls.update();
      this.cameraGoal = null;
    }
    this.requestRender();
  }

  public syncState(
    state: GameState,
    events: GameEvent[] = [],
    debtHighlightIndices: number[] = [],
    heldTokenPositions: Record<string, number> = {}
  ) {
    this.currentState = state;
    this.debtHighlightSet = new Set(debtHighlightIndices);
    this.heldTokenPositions = heldTokenPositions;

    const inAuction = state.phase === 'auction' && Boolean(state.activeAuction);
    if (this.wasInAuction && !inAuction && this.preAuctionCamera) {
      if (!this.auctionCameraOverridden) {
        this.cameraGoal = {
          position: this.preAuctionCamera.position.clone(),
          target: this.preAuctionCamera.target.clone(),
        };
      }
      this.preAuctionCamera = null;
      this.auctionCameraOverridden = false;
    }
    this.wasInAuction = inAuction;

    // If player just bought/declined while auto-follow was holding closeup, trigger smooth return
    const motionBusyNow = Boolean(this.diceAnim || this.hopDelayTimer > 0 || this.hopQueue.length > 0);
    if (
      this.autoFollowActive &&
      !this.autoFollowOverridden &&
      !this.wasInAuction &&
      !motionBusyNow &&
      state.pendingBuySpaceIndex === null &&
      this.autoFollowReturnTimer === 0
    ) {
      this.autoFollowReturnTimer = 0.45;
    }

    // Update 3D tile footers (list price when unowned -> current rent when owned/upgraded)
    this.tileAtlas.updateTileFooters(
      state.spaces.map((s) => getBoardSpaceFooter(state, s))
    );

    // Sync ownership strips, perimeter owner frames, mortgage overlays, debt rings, and 3D upgrades
    for (const s of state.spaces) {
      const strip = this.ownerStrips[s.index];
      const oFrame = this.ownerFrames[s.index];
      const mort = this.mortgageOverlays[s.index];
      const ring = this.debtRings[s.index];
      if (s.ownerId) {
        const owner = state.players.find((p) => p.id === s.ownerId);
        if (owner) {
          strip.visible = true;
          const sm = strip.material as THREE.MeshStandardMaterial;
          sm.color.set(owner.accentColor);
          sm.emissive.set(owner.accentColor);
          if (oFrame) {
            oFrame.visible = true;
            (oFrame.material as THREE.MeshBasicMaterial).color.set(owner.accentColor);
          }
        }
      } else {
        strip.visible = false;
        if (oFrame) oFrame.visible = false;
      }
      mort.visible = s.mortgaged;
      ring.visible = this.debtHighlightSet.has(s.index);

      // Update 3D upgrade miniatures only when level/color changes
      if (this.upgradeLevels[s.index] !== s.level || this.upgradeColors[s.index] !== s.color) {
        const prev = this.upgradeGroups[s.index];
        if (prev) {
          this.scene.remove(prev);
          prev.traverse((c) => {
            if ((c as THREE.Mesh).isMesh) {
              const mesh = c as THREE.Mesh;
              mesh.geometry.dispose();
              if (Array.isArray(mesh.material)) {
                mesh.material.forEach((m) => m.dispose());
              } else {
                mesh.material.dispose();
              }
            }
          });
          this.upgradeGroups[s.index] = null;
        }
        this.upgradeLevels[s.index] = s.level;
        this.upgradeColors[s.index] = s.color;
        if (s.level > 0) {
          const tile = BOARD_LAYOUT[s.index];
          const group = createUpgradeGroup(s.level, s.color);
          group.position.set(
            tile.x + tile.inwardX * (tile.depth / 2 - 0.36),
            BOARD_TOP_Y + 0.015,
            tile.z + tile.inwardZ * (tile.depth / 2 - 0.36)
          );
          group.rotation.y = tile.rotY;
          group.scale.setScalar(0.01);
          this.scene.add(group);
          this.upgradeGroups[s.index] = group;
          this.upgradePopScales[s.index] = 0.01;
          this.spawnParticles(group.position.x, BOARD_TOP_Y + 0.6, group.position.z, s.color, 10);
        }
      }
    }

    // Sync players (add/update/remove tokens with overhead blip pins)
    this.activePlayerId =
      state.phase !== 'lobby' && state.phase !== 'game_over'
        ? state.turnOrder[state.activePlayerIndex] ?? null
        : null;

    // Defer visual active morph until dice tumble, settle beat, and token hop finish
    const isMotionBusy = Boolean(this.diceAnim || this.hopDelayTimer > 0 || this.hopQueue.length > 0);
    if (!isMotionBusy || !this.visualActivePlayerId) {
      this.visualActivePlayerId = this.activePlayerId;
    }

    const activeIds = new Set(state.players.filter((p) => !p.bankrupt).map((p) => p.id));
    for (const [id, entry] of this.tokenMeshes) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.group);
        entry.handle.dispose();
        this.tokenMeshes.delete(id);
      }
    }

    for (const p of state.players) {
      if (p.bankrupt) continue;
      const initial = getPlayerInitials(p.name);
      const avatarUrl = p.avatarDataUrl ?? null;
      let entry = this.tokenMeshes.get(p.id);
      if (
        !entry ||
        entry.shape !== p.tokenShape ||
        entry.color !== p.accentColor ||
        entry.initial !== initial ||
        entry.avatarUrl !== avatarUrl
      ) {
        const prevBlend = entry ? entry.activeBlend : p.id === this.visualActivePlayerId ? 1 : 0;
        if (entry) {
          this.scene.remove(entry.group);
          entry.handle.dispose();
        }
        const handle = createPlayerToken(
          p.tokenShape,
          p.accentColor,
          this.shadowTex,
          initial,
          avatarUrl,
          () => this.requestRender()
        );
        handle.setActiveBlend(prevBlend);
        const s = p.id === this.visualActivePlayerId ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;
        handle.group.scale.setScalar(s);
        const slot = this.findPlayerSlot(state, p.id, p.position);
        handle.group.position.set(slot.x, BOARD_TOP_Y + 0.012, slot.z);
        this.scene.add(handle.group);
        entry = {
          handle,
          group: handle.group,
          shape: p.tokenShape,
          color: p.accentColor,
          initial,
          avatarUrl,
          activeBlend: prevBlend,
        };
        this.tokenMeshes.set(p.id, entry);
      }
    }

    // Process animation events (strictly sequence dice roll -> settle pause -> token hop)
    let sawDiceRoll = false;
    for (const ev of events) {
      if (ev.type === 'DICE_ROLLED') {
        sawDiceRoll = true;
        this.movementInFlight = true;
        this.startDiceAnimation(ev.die1, ev.die2, ev.animSeed);
        this.hopDelayTimer = Math.max(
          this.hopDelayTimer,
          this.fastMode ? 0.14 : DICE_SETTLE_PAUSE
        );
      } else if (ev.type === 'TOKEN_MOVED') {
        const waypoints = ev.path.map((idx) => this.findPlayerSlot(state, ev.playerId, idx));
        if (waypoints.length > 0) {
          this.movementInFlight = true;
          this.hopQueue.push({
            playerId: ev.playerId,
            waypoints,
            segmentIndex: 0,
            segmentElapsed: 0,
            segmentDuration: ev.instant
              ? this.fastMode ? 0.04 : 0.055
              : this.fastMode ? 0.075 : HOP_SEGMENT_DURATION,
            startX: 0,
            startZ: 0,
            segmentStarted: false,
            instant: !!ev.instant,
          });
          if (this.activePreset === 'follow') {
            if (sawDiceRoll || this.diceAnim || this.hopDelayTimer > 0) {
              this.pendingFollowCam = true;
            } else {
              this.setCameraPreset('follow');
            }
          } else if (this.activePreset === 'overview' && this.autoFollowMove && !this.titleOrbitEnabled) {
            this.autoFollowOverridden = false;
            this.autoFollowReturnTimer = 0;
            this.autoFollowActive = true;
          }
        }
      } else if (ev.type === 'TURN_CHANGED') {
        const nextP = state.players.find((p) => p.id === ev.playerId);
        if (nextP && !nextP.bankrupt) {
          const slot = this.findPlayerSlot(state, nextP.id, nextP.position);
          this.spawnPing(slot.x, slot.z, nextP.accentColor, 0.9);
          if (this.activePreset === 'follow' && !this.titleOrbitEnabled) {
            this.cameraGoal = this.computePresetGoal('follow');
          }
        }
      } else if (ev.type === 'SPACE_BOUGHT') {
        const tile = BOARD_LAYOUT[ev.spaceIndex];
        this.spawnParticles(tile.x, BOARD_TOP_Y + 0.4, tile.z, ev.color, 12);
      } else if (ev.type === 'AUCTION_SPOTLIGHT') {
        if (!this.preAuctionCamera) {
          this.preAuctionCamera = {
            position: this.camera.position.clone(),
            target: this.controls.target.clone(),
          };
          this.auctionCameraOverridden = false;
        }
        const tile = BOARD_LAYOUT[ev.spaceIndex];
        const isPortrait = this.camera.aspect < 1.1;
        const dist = isPortrait ? 11.5 : 8.5;
        const camY = isPortrait ? 11.5 : 9.2;
        // Offset target slightly downward in world-Z/inward so the tile sits cleanly above AuctionBar
        this.cameraGoal = {
          position: new THREE.Vector3(
            tile.x - tile.inwardX * dist,
            camY,
            tile.z - tile.inwardZ * dist
          ),
          target: new THREE.Vector3(
            tile.x + tile.inwardX * 0.4,
            BOARD_TOP_Y - (isPortrait ? 1.1 : 0.7),
            tile.z + tile.inwardZ * 0.4
          ),
        };
      }
    }

    // Never teleport tokens while a dice roll, settle beat, or hop sequence is active
    if (this.hopQueue.length === 0 && !this.diceAnim && this.hopDelayTimer <= 0) {
      this.seatAllTokens(state);
    }

    this.updateActiveBeacon();
    this.requestRender();
  }

  private getEffectivePosition(state: GameState, playerId: string, fallbackPos: number): number {
    const held = this.heldTokenPositions[playerId];
    return typeof held === 'number' ? held : fallbackPos;
  }

  private findPlayerSlot(state: GameState, playerId: string, spaceIndex: number) {
    const occupants = state.players.filter(
      (p) => !p.bankrupt && this.getEffectivePosition(state, p.id, p.position) === spaceIndex
    );
    const slotIdx = Math.max(0, occupants.findIndex((p) => p.id === playerId));
    return getTokenSlotPosition(spaceIndex, slotIdx, Math.max(1, occupants.length));
  }

  private seatAllTokens(state: GameState) {
    for (const p of state.players) {
      if (p.bankrupt) continue;
      const entry = this.tokenMeshes.get(p.id);
      if (!entry) continue;
      const effectivePos = this.getEffectivePosition(state, p.id, p.position);
      const slot = this.findPlayerSlot(state, p.id, effectivePos);
      entry.group.position.set(slot.x, BOARD_TOP_Y + 0.012, slot.z);
      const isActive = p.id === this.visualActivePlayerId;
      const s = isActive ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;
      entry.group.scale.set(s, s, s);
      entry.handle.setActiveBlend(entry.activeBlend);
    }
    this.updateActiveBeacon();
  }

  private updateActiveBeacon() {
    const beaconId = this.visualActivePlayerId ?? this.activePlayerId;
    if (!beaconId) {
      this.activeBeacon.visible = false;
      return;
    }
    const entry = this.tokenMeshes.get(beaconId);
    if (!entry) {
      this.activeBeacon.visible = false;
      return;
    }
    this.activeBeacon.visible = true;
    this.activeBeacon.position.set(entry.group.position.x, BOARD_TOP_Y, entry.group.position.z);
    this.activeBeaconRingMat.color.set(entry.color);
  }

  private spawnPing(x: number, z: number, color: string, duration = 0.85) {
    this.pingAnim = { x, z, color, elapsed: 0, duration };
    this.pingRing.visible = true;
    this.pingRing.position.set(x, BOARD_TOP_Y + 0.04, z);
    (this.pingRing.material as THREE.MeshBasicMaterial).color.set(color);
    this.requestRender();
  }

  private startDiceAnimation(die1: number, die2: number, animSeed: number) {
    const spots = computeDiceLandingSpots(animSeed);
    this.lastDiceCenter = { x: spots.center.x, z: spots.center.z };
    if (this.activePreset === 'dice' && !this.titleOrbitEnabled) {
      this.cameraGoal = this.computePresetGoal('dice');
    }
    this.diceAnim = {
      die1,
      die2,
      elapsed: 0,
      duration: this.fastMode ? 0.52 : DICE_ROLL_DURATION,
      startQ1: this.dice1Obj.mesh.quaternion.clone(),
      startQ2: this.dice2Obj.mesh.quaternion.clone(),
      targetQ1: getDieTopQuaternion(die1, spots.die1.yaw),
      targetQ2: getDieTopQuaternion(die2, spots.die2.yaw),
      startPos1: {
        x: THREE.MathUtils.clamp(spots.die1.x + spots.throwOffset.x, -5.8, 5.8),
        z: THREE.MathUtils.clamp(spots.die1.z + spots.throwOffset.z, -5.8, 5.8),
      },
      startPos2: {
        x: THREE.MathUtils.clamp(spots.die2.x + spots.throwOffset.x, -5.8, 5.8),
        z: THREE.MathUtils.clamp(spots.die2.z + spots.throwOffset.z, -5.8, 5.8),
      },
      targetPos1: { x: spots.die1.x, z: spots.die1.z },
      targetPos2: { x: spots.die2.x, z: spots.die2.z },
      seedOffset: (animSeed % 17) * 0.1,
    };
  }

  private spawnParticles(x: number, y: number, z: number, colorHex: string, count: number) {
    this.particleColor.set(colorHex);
    let spawned = 0;
    for (let i = 0; i < PARTICLE_COUNT && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        const ang = (Math.PI * 2 * spawned) / count + Math.random() * 0.4;
        const spd = 1.6 + Math.random() * 2.4;
        p.vx = Math.cos(ang) * spd;
        p.vy = 2.6 + Math.random() * 2.5;
        p.vz = Math.sin(ang) * spd;
        p.life = 0;
        p.maxLife = 0.55 + Math.random() * 0.25;
        p.scale = 1;
        this.particleMesh.setColorAt(i, this.particleColor);
        spawned++;
      }
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private handlePointerMove = (e: PointerEvent) => {
    const now = performance.now();
    if (now - this.lastRaycastMs < 50) return;
    this.lastRaycastMs = now;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.proxyMeshes, false);
    if (hits.length > 0) {
      const idx = hits[0].object.userData.spaceIndex as number;
      if (this.hoveredSpaceIndex !== idx) {
        this.hoveredSpaceIndex = idx;
        const tile = BOARD_LAYOUT[idx];
        this.hoverRing.visible = true;
        this.hoverRing.position.set(tile.x, BOARD_TOP_Y + 0.026, tile.z);
        this.hoverRing.rotation.z = tile.rotY;
        this.hoverRing.scale.set(tile.width / 1.78, tile.depth / 3.0, 1);
        this.renderer.domElement.style.cursor = 'pointer';
        this.requestRender();
      }
    } else if (this.hoveredSpaceIndex !== null) {
      this.hoveredSpaceIndex = null;
      this.hoverRing.visible = false;
      this.renderer.domElement.style.cursor = 'grab';
      this.requestRender();
    }
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
  };

  private handlePointerUp = (e: PointerEvent) => {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const slop = e.pointerType === 'touch' ? 10 : 6;
    if (Math.hypot(dx, dy) > slop) return; // Dragged camera, not a tap/click
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.proxyMeshes, false);
    if (hits.length > 0) {
      const idx = hits[0].object.userData.spaceIndex as number;
      this.callbacks.onSelectSpace(idx);
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onWebGLContextLost?.();
  };

  private handleResize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const prevAspect = this.camera.aspect;
    const nextAspect = w / h;
    const wasPortrait = prevAspect < 1.1;
    const isPortrait = nextAspect < 1.1;

    this.camera.aspect = nextAspect;
    this.camera.far = isPortrait ? 240 : 160;
    this.camera.updateProjectionMatrix();
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) fog.density = isPortrait ? 0.003 : 0.0095;
    this.hemiLight.intensity = isPortrait ? 0.36 : 0.44;
    this.keyLight.intensity = isPortrait ? 1.38 : 1.56;
    this.controls.maxDistance = isPortrait
      ? Math.max(48, this.getPortraitFitDistance() * 1.4)
      : 48;

    this.renderer.setSize(w, h);

    // Reframe overview / bird's-eye cleanly when crossing portrait/landscape threshold
    if (
      !this.titleOrbitEnabled &&
      (wasPortrait !== isPortrait || (isPortrait && Math.abs(prevAspect - nextAspect) > 0.05)) &&
      (this.activePreset === 'overview' || this.activePreset === 'topdown')
    ) {
      this.setCameraPreset(this.activePreset, true);
    }
    this.requestRender();
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 50);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 50);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  /** On-demand render scheduler: wakes only while animating/dragging (~0% GPU when idle). */
  public requestRender() {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.rafId = requestAnimationFrame((now) => {
      if (this.disposed) return;
      this.renderDirty = false;
      const rawDt = this.lastTickTime ? (now - this.lastTickTime) / 1000 : 0.016;
      this.lastTickTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), this.isSoftwareGl ? 0.2 : 0.1);

      const keepGoing = this.stepAnimations(dt);
      // Keep pan target within board footprint so players can never lose the board off-screen
      const maxPan = BOARD_SIZE * 0.54;
      this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -maxPan, maxPan);
      this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -maxPan, maxPan);
      this.controls.target.y = THREE.MathUtils.clamp(this.controls.target.y, -1.5, 2.0);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || keepGoing) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) this.afterDraw(done);
      else done();
    });
  }

  private stepAnimations(dt: number): boolean {
    let active = false;

    // Slow gentle turntable orbit during Lobby title screen (disabled on software WebGL after initial shot)
    if (this.titleOrbitEnabled && !this.isSoftwareGl) {
      this.titleAngle += dt * 0.14;
      const isPortrait = this.camera.aspect < 1.1;
      const scale = isPortrait ? Math.max(1, (this.getPortraitFitDistance() * 1.15) / 32) : 1;
      const radius = 26 * scale;
      this.camera.position.set(
        Math.sin(this.titleAngle) * radius,
        18.5 * scale,
        Math.cos(this.titleAngle) * radius
      );
      this.controls.target.set(0, 0.4, 0);
      active = true;
    }

    // Damped camera preset transitions
    if (this.cameraGoal) {
      const k = this.isSoftwareGl ? 100 : 6.2;
      const alpha = 1 - Math.exp(-k * dt);
      this.camera.position.lerp(this.cameraGoal.position, alpha);
      this.controls.target.lerp(this.cameraGoal.target, alpha);
      if (
        this.camera.position.distanceTo(this.cameraGoal.position) < 0.05 &&
        this.controls.target.distanceTo(this.cameraGoal.target) < 0.05
      ) {
        this.camera.position.copy(this.cameraGoal.position);
        this.controls.target.copy(this.cameraGoal.target);
        this.cameraGoal = null;
      } else {
        active = true;
      }
    }

    // Seeded 3D dice tumble animation sweeping dynamically across the center felt
    if (this.diceAnim) {
      const d = this.diceAnim;
      d.elapsed += dt;
      const t = Math.min(1, d.elapsed / d.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const bounce = Math.abs(Math.sin(t * Math.PI * 3.1)) * (1 - t) * 3.6;
      const y = BOARD_TOP_Y + 0.54 + bounce;
      const arcSwirl = (1 - t) * 0.45;
      const x1 = THREE.MathUtils.lerp(d.startPos1.x, d.targetPos1.x, easeOut) + Math.sin(t * 9 + d.seedOffset) * arcSwirl;
      const z1 = THREE.MathUtils.lerp(d.startPos1.z, d.targetPos1.z, easeOut) + Math.cos(t * 7 + d.seedOffset) * arcSwirl;
      const x2 = THREE.MathUtils.lerp(d.startPos2.x, d.targetPos2.x, easeOut) - Math.sin(t * 8 + d.seedOffset) * arcSwirl;
      const z2 = THREE.MathUtils.lerp(d.startPos2.z, d.targetPos2.z, easeOut) + Math.sin(t * 10 + d.seedOffset) * arcSwirl;
      this.dice1Obj.mesh.position.set(x1, y, z1);
      this.dice2Obj.mesh.position.set(x2, y, z2);
      const liftRatio = Math.min(1, bounce / 3.6);
      const shadowScale = THREE.MathUtils.lerp(1, 0.58, liftRatio);
      this.die1Shadow.position.set(x1, BOARD_TOP_Y + 0.018, z1);
      this.die2Shadow.position.set(x2, BOARD_TOP_Y + 0.018, z2);
      this.die1Shadow.scale.setScalar(shadowScale);
      this.die2Shadow.scale.setScalar(shadowScale);
      this.dieShadowMat.opacity = THREE.MathUtils.lerp(0.72, 0.24, liftRatio);

      if (t < 0.88) {
        const spin = (1 - t) * 14 * dt;
        _quat.setFromAxisAngle(_axisX, spin);
        this.dice1Obj.mesh.quaternion.premultiply(_quat);
        _quat.setFromAxisAngle(_axisZ, spin * 0.9);
        this.dice1Obj.mesh.quaternion.premultiply(_quat);
        _quat.setFromAxisAngle(_axisZ, -spin * 1.1);
        this.dice2Obj.mesh.quaternion.premultiply(_quat);
        _quat.setFromAxisAngle(_axisX, spin * 0.8);
        this.dice2Obj.mesh.quaternion.premultiply(_quat);
      } else {
        const settle = (t - 0.88) / 0.12;
        this.dice1Obj.mesh.quaternion.slerp(d.targetQ1, settle);
        this.dice2Obj.mesh.quaternion.slerp(d.targetQ2, settle);
      }

      if (t >= 1) {
        this.dice1Obj.mesh.position.set(d.targetPos1.x, BOARD_TOP_Y + 0.54, d.targetPos1.z);
        this.dice2Obj.mesh.position.set(d.targetPos2.x, BOARD_TOP_Y + 0.54, d.targetPos2.z);
        this.die1Shadow.position.set(d.targetPos1.x, BOARD_TOP_Y + 0.018, d.targetPos1.z);
        this.die2Shadow.position.set(d.targetPos2.x, BOARD_TOP_Y + 0.018, d.targetPos2.z);
        this.die1Shadow.scale.setScalar(1);
        this.die2Shadow.scale.setScalar(1);
        this.dieShadowMat.opacity = 0.72;
        this.dice1Obj.mesh.quaternion.copy(d.targetQ1);
        this.dice2Obj.mesh.quaternion.copy(d.targetQ2);
        this.diceAnim = null;
        this.hopDelayTimer = Math.max(this.hopDelayTimer, DICE_SETTLE_PAUSE);
        this.spawnParticles(
          (d.targetPos1.x + d.targetPos2.x) / 2,
          BOARD_TOP_Y + 0.35,
          (d.targetPos1.z + d.targetPos2.z) / 2,
          '#D4A14A',
          8
        );
        active = true;
      } else {
        active = true;
      }
    }

    // Brief beat after dice settle so players can clearly read the rolled numbers before hopping begins
    if (!this.diceAnim && this.hopDelayTimer > 0) {
      this.hopDelayTimer = Math.max(0, this.hopDelayTimer - dt);
      active = true;
      if (this.hopDelayTimer === 0 && this.pendingFollowCam) {
        this.pendingFollowCam = false;
        this.setCameraPreset('follow');
      }
    }

    // Token parabolic hop queue (strictly gated until dice tumble + settle pause complete)
    if (!this.diceAnim && this.hopDelayTimer <= 0 && this.hopQueue.length > 0) {
      const hop = this.hopQueue[0];
      const entry = this.tokenMeshes.get(hop.playerId);
      if (!entry || hop.waypoints.length === 0) {
        this.hopQueue.shift();
      } else {
        if (!hop.segmentStarted) {
          hop.startX = entry.group.position.x;
          hop.startZ = entry.group.position.z;
          hop.segmentStarted = true;
        }
        const target = hop.waypoints[hop.segmentIndex];
        hop.segmentElapsed += dt;
        const t = Math.min(1, hop.segmentElapsed / hop.segmentDuration);
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const baseScale = hop.playerId === this.visualActivePlayerId ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;

        entry.group.position.x = THREE.MathUtils.lerp(hop.startX, target.x, ease);
        entry.group.position.z = THREE.MathUtils.lerp(hop.startZ, target.z, ease);
        const arc = hop.instant ? Math.sin(t * Math.PI) * 1.45 : Math.sin(t * Math.PI) * 0.78;
        entry.group.position.y = BOARD_TOP_Y + 0.012 + arc;
        const sy = baseScale * (1 + Math.sin(t * Math.PI) * 0.16);
        const sxz = baseScale * (1 - Math.sin(t * Math.PI) * 0.07);
        entry.group.scale.set(sxz, sy, sxz);

        if (t >= 1) {
          entry.group.position.set(target.x, BOARD_TOP_Y + 0.012, target.z);
          entry.group.scale.set(baseScale, baseScale, baseScale);
          hop.segmentIndex += 1;
          hop.segmentElapsed = 0;
          hop.segmentStarted = false;
          if (hop.segmentIndex >= hop.waypoints.length) {
            this.hopQueue.shift();
            if (this.currentState) this.seatAllTokens(this.currentState);
            this.spawnPing(target.x, target.z, entry.color, 0.95);
          }
        }
        // Continuously track the hopping token when Follow camera or default Auto-Follow-on-Move is active
        const shouldTrackMove =
          !this.titleOrbitEnabled &&
          (this.activePreset === 'follow' ||
            (this.activePreset === 'overview' &&
              this.autoFollowMove &&
              this.autoFollowActive &&
              !this.autoFollowOverridden));
        if (shouldTrackMove) {
          const wx = entry.group.position.x;
          const wz = entry.group.position.z;
          const radialLen = Math.hypot(wx, wz);
          const inX = radialLen > 0.5 ? -wx / radialLen : 0;
          const inZ = radialLen > 0.5 ? -wz / radialLen : -1;
          this.cameraGoal = this.computeFollowGoalForPos(wx, wz, inX, inZ);
        }
        this.updateActiveBeacon();
        active = true;
      }
    }

    // Fire movement-complete callback once dice tumble, settle pause, and every token hop finish
    if (this.movementInFlight && !this.diceAnim && this.hopDelayTimer <= 0 && this.hopQueue.length === 0) {
      this.movementInFlight = false;
      // Only morph the active player token AFTER movement finishes completely
      if (this.visualActivePlayerId !== this.activePlayerId) {
        this.visualActivePlayerId = this.activePlayerId;
        this.updateActiveBeacon();
        if (this.currentState) this.seatAllTokens(this.currentState);
      }
      if (this.autoFollowActive && !this.autoFollowOverridden && !this.wasInAuction) {
        this.autoFollowReturnTimer = 0.75;
      }
      this.callbacks.onMovementComplete?.();
    }

    // Gently return to Overview after an auto-follow move finishes (hold while deciding Buy/Auction)
    if (this.autoFollowReturnTimer > 0) {
      const awaitingBuyDecision =
        this.currentState?.phase === 'action' &&
        this.currentState.pendingBuySpaceIndex !== null;
      if (!awaitingBuyDecision) {
        this.autoFollowReturnTimer = Math.max(0, this.autoFollowReturnTimer - dt);
        active = true;
        if (this.autoFollowReturnTimer === 0) {
          this.autoFollowActive = false;
          if (
            this.activePreset === 'overview' &&
            !this.autoFollowOverridden &&
            !this.wasInAuction &&
            !this.titleOrbitEnabled
          ) {
            this.cameraGoal = this.computePresetGoal('overview');
          }
        }
      }
    }

    // Expanding sonar blip ring animation
    if (this.pingAnim) {
      const p = this.pingAnim;
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / p.duration);
      const scale = THREE.MathUtils.lerp(0.95, 2.85, 1 - Math.pow(1 - t, 3));
      this.pingRing.scale.set(scale, scale, 1);
      (this.pingRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      if (t >= 1) {
        this.pingRing.visible = false;
        this.pingAnim = null;
      } else {
        active = true;
      }
    }

    // Smoothly morph tokens between idle poker-chip medallion (0) and active chess pawn + floating orb (1)
    const morphTargetId = this.visualActivePlayerId ?? this.activePlayerId;
    for (const [id, entry] of this.tokenMeshes) {
      const targetBlend = id === morphTargetId ? 1 : 0;
      if (Math.abs(entry.activeBlend - targetBlend) > 0.004) {
        const next = THREE.MathUtils.damp(entry.activeBlend, targetBlend, 9, dt);
        entry.activeBlend = Math.abs(next - targetBlend) < 0.008 ? targetBlend : next;
        entry.handle.setActiveBlend(entry.activeBlend);
        active = true;
      }
    }

    // Spring pop-in for newly constructed 3D upgrades
    for (let i = 0; i < 40; i++) {
      const grp = this.upgradeGroups[i];
      if (grp && this.upgradePopScales[i] < 0.999) {
        const next = THREE.MathUtils.damp(this.upgradePopScales[i], 1, 11, dt);
        this.upgradePopScales[i] = next > 0.995 ? 1 : next;
        grp.scale.setScalar(this.upgradePopScales[i]);
        active = true;
      }
    }

    // Pooled particles update
    let pDirty = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        pDirty = true;
        continue;
      }
      p.vy -= 9.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < BOARD_TOP_Y + 0.05) {
        p.y = BOARD_TOP_Y + 0.05;
        p.vy *= -0.35;
      }
      const s = (1 - p.life / p.maxLife) * 0.95;
      _vec3A.set(p.x, p.y, p.z);
      _scale.set(s, s, s);
      _quat.identity();
      _mat4.compose(_vec3A, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      pDirty = true;
      active = true;
    }
    if (pDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // Avoid unused warning for scratch vector
    _vec3B.set(0, 0, 0);
    return active;
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timeoutId);
    this.resizeObserver.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('webglcontextlost', this.handleContextLost);
    this.controls.dispose();
    this.dice1Obj.dispose();
    this.dice2Obj.dispose();
    this.dieShadowGeo.dispose();
    this.dieShadowMat.dispose();
    for (const entry of this.tokenMeshes.values()) {
      entry.handle.dispose();
    }
    this.tokenMeshes.clear();
    this.activeBeacon.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
        else m.dispose();
      }
    });
    this.pingRing.geometry.dispose();
    (this.pingRing.material as THREE.Material).dispose();
    this.selectedRing.geometry.dispose();
    (this.selectedRing.material as THREE.Material).dispose();
    this.tileAtlas.cancelPending();
    this.tileAtlas.texture.dispose();
    this.centerTex.dispose();
    this.shadowTex.dispose();
    this.envMap.dispose();
    this.pmrem.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
