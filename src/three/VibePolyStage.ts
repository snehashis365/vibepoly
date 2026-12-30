import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { CameraPreset, GameEvent, GameState, GraphicsTier, TokenShape } from '../game/types';
import {
  buildCenterBoardTexture,
  buildContactShadowTexture,
  buildTileAtlas,
  type TileAtlas,
} from './atlas';
import { BOARD_LAYOUT, BOARD_SIZE, BOARD_TOP_Y, getTokenSlotPosition } from './boardLayout';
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

  private tokenMeshes = new Map<
    string,
    { handle: PlayerTokenHandle; group: THREE.Group; shape: TokenShape; color: string; initial: string }
  >();
  private dice1Obj: { mesh: THREE.Mesh; dispose: () => void };
  private dice2Obj: { mesh: THREE.Mesh; dispose: () => void };
  private diceGroup = new THREE.Group();
  private diceAnim: DiceAnim | null = null;

  private hopQueue: HopAnimation[] = [];
  private hopDelayTimer = 0;
  private pendingFollowCam = false;
  private movementInFlight = false;
  private activeBeacon: THREE.Group;
  private activeBeaconRingMat: THREE.MeshBasicMaterial;
  private activeBeaconArrow: THREE.Mesh;
  private activePlayerId: string | null = null;
  private pingRing: THREE.Mesh;
  private pingAnim: PingAnim | null = null;
  private cameraGoal: CameraGoal | null = null;
  private activePreset: CameraPreset = 'overview';
  private titleOrbitEnabled = true;
  private titleAngle = 0.6;
  private currentState: GameState | null = null;
  private hoveredSpaceIndex: number | null = null;
  private debtHighlightSet = new Set<number>();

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
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.5, 160);
    this.camera.position.set(0, 32, 26.5);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.tierSettings.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Preserve true vivid board-game & brand-logo saturation (avoid ACES pastel washout)
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tierSettings.maxDpr));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = this.tierSettings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

    // Balanced lighting rig under NoToneMapping: vivid true colors, crisp shadows, zero clipping
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#161C28', 0.48);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight('#FFFBF0', 0.96);
    this.keyLight.position.set(12, 26, 14);
    this.keyLight.castShadow = this.tierSettings.shadows;
    this.keyLight.shadow.mapSize.set(this.tierSettings.shadowMapSize, this.tierSettings.shadowMapSize);
    const d = 15;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 58;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight('#CFE0FF', 0.22);
    rim.position.set(-16, 14, -16);
    this.scene.add(rim);

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 48;
    this.controls.target.set(0, 0.5, 0);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      // Manual input always wins immediately
      this.cameraGoal = null;
      this.titleOrbitEnabled = false;
    });

    // Procedural texture atlases (repaints automatically as real-life internet brand logos load)
    this.tileAtlas = buildTileAtlas(
      this.tierSettings.atlasSize,
      this.tierSettings.anisotropy,
      () => this.requestRender()
    );
    this.centerTex = buildCenterBoardTexture(
      this.tierSettings.tier === 'eco' ? 512 : 1024,
      this.tierSettings.anisotropy
    );
    this.shadowTex = buildContactShadowTexture();

    // Build tabletop & board
    this.hoverRing = this.buildBoardAndTable();

    // Active player locator beacon (double high-contrast ring + floating downward chevron arrow)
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
      new THREE.RingGeometry(0.82, 0.9, 32),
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
    this.activeBeaconArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.48, 4),
      new THREE.MeshBasicMaterial({ color: '#FFD600', depthTest: false })
    );
    this.activeBeaconArrow.rotation.x = Math.PI;
    this.activeBeaconArrow.position.y = 3.05;
    this.activeBeaconArrow.renderOrder = 35;
    const arrowTipRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.21, 0.036, 6, 4),
      new THREE.MeshBasicMaterial({ color: '#FFFFFF', depthTest: false })
    );
    arrowTipRim.rotation.x = Math.PI / 2;
    arrowTipRim.position.y = 3.25;
    arrowTipRim.renderOrder = 36;
    this.activeBeacon.add(innerHalo, outerHalo, this.activeBeaconArrow, arrowTipRim);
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

    // Dice parked neatly in the open lower-left well so the VIBEPOLY emblem stays unobstructed
    this.dice1Obj = createDiceMesh();
    this.dice2Obj = createDiceMesh();
    this.dice1Obj.mesh.position.set(-4.0, BOARD_TOP_Y + 0.54, 3.6);
    this.dice2Obj.mesh.position.set(-2.3, BOARD_TOP_Y + 0.54, 4.3);
    this.dice1Obj.mesh.quaternion.copy(getDieTopQuaternion(5, 0.22));
    this.dice2Obj.mesh.quaternion.copy(getDieTopQuaternion(3, -0.35));
    this.diceGroup.add(this.dice1Obj.mesh, this.dice2Obj.mesh);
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

    // Hover highlight frame
    const hover = new THREE.Mesh(
      new THREE.PlaneGeometry(1.78, 3.0),
      new THREE.MeshBasicMaterial({
        color: '#D4A14A',
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    hover.rotation.x = -Math.PI / 2;
    hover.visible = false;
    hover.position.y = BOARD_TOP_Y + 0.026;
    this.scene.add(hover);
    return hover;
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

  public setCameraPreset(preset: CameraPreset, immediate = false) {
    this.activePreset = preset;
    this.titleOrbitEnabled = false;
    if (preset === 'topdown') {
      // Straight overhead Bird's-Eye framing all 40 spaces unobstructed inside sidebars & above bottom dock
      this.cameraGoal = {
        position: new THREE.Vector3(0, 42, 0.8),
        target: new THREE.Vector3(0, 0.4, 0.4),
      };
    } else if (preset === 'dice') {
      this.cameraGoal = {
        position: new THREE.Vector3(-2.8, 13.5, 13.5),
        target: new THREE.Vector3(-2.8, BOARD_TOP_Y + 0.4, 3.6),
      };
    } else if (preset === 'follow' && this.currentState) {
      const activeId = this.currentState.turnOrder[this.currentState.activePlayerIndex];
      const player = this.currentState.players.find((p) => p.id === activeId);
      if (player) {
        const tile = BOARD_LAYOUT[player.position];
        const dist = 12;
        this.cameraGoal = {
          position: new THREE.Vector3(
            tile.x - tile.inwardX * dist * 0.72,
            11.5,
            tile.z - tile.inwardZ * dist * 0.72
          ),
          target: new THREE.Vector3(tile.x * 0.7, BOARD_TOP_Y + 0.4, tile.z * 0.7),
        };
      }
    } else {
      // Overview: commanding hero angle keeping all 4 corners cleanly inside the sidebars & above dock
      this.cameraGoal = {
        position: new THREE.Vector3(0, 32, 26.5),
        target: new THREE.Vector3(0, 0.2, 0.4),
      };
    }
    if (immediate && this.cameraGoal) {
      this.camera.position.copy(this.cameraGoal.position);
      this.controls.target.copy(this.cameraGoal.target);
      this.controls.update();
      this.cameraGoal = null;
    }
    this.requestRender();
  }

  public syncState(state: GameState, events: GameEvent[] = [], debtHighlightIndices: number[] = []) {
    this.currentState = state;
    this.debtHighlightSet = new Set(debtHighlightIndices);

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
              (c as THREE.Mesh).geometry.dispose();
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
      const initial = (p.name.trim()[0] || '?').toUpperCase();
      let entry = this.tokenMeshes.get(p.id);
      if (
        !entry ||
        entry.shape !== p.tokenShape ||
        entry.color !== p.accentColor ||
        entry.initial !== initial
      ) {
        if (entry) {
          this.scene.remove(entry.group);
          entry.handle.dispose();
        }
        const handle = createPlayerToken(p.tokenShape, p.accentColor, this.shadowTex, initial);
        const s = p.id === this.activePlayerId ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;
        handle.group.scale.setScalar(s);
        const slot = this.findPlayerSlot(state, p.id, p.position);
        handle.group.position.set(slot.x, BOARD_TOP_Y + 0.012, slot.z);
        this.scene.add(handle.group);
        entry = { handle, group: handle.group, shape: p.tokenShape, color: p.accentColor, initial };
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
        this.hopDelayTimer = Math.max(this.hopDelayTimer, DICE_SETTLE_PAUSE);
      } else if (ev.type === 'TOKEN_MOVED') {
        const waypoints = ev.path.map((idx) => this.findPlayerSlot(state, ev.playerId, idx));
        if (waypoints.length > 0) {
          this.movementInFlight = true;
          this.hopQueue.push({
            playerId: ev.playerId,
            waypoints,
            segmentIndex: 0,
            segmentElapsed: 0,
            segmentDuration: ev.instant ? 0.055 : HOP_SEGMENT_DURATION,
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
          }
        }
      } else if (ev.type === 'TURN_CHANGED') {
        const nextP = state.players.find((p) => p.id === ev.playerId);
        if (nextP && !nextP.bankrupt) {
          const slot = this.findPlayerSlot(state, nextP.id, nextP.position);
          this.spawnPing(slot.x, slot.z, nextP.accentColor, 0.9);
        }
      } else if (ev.type === 'SPACE_BOUGHT') {
        const tile = BOARD_LAYOUT[ev.spaceIndex];
        this.spawnParticles(tile.x, BOARD_TOP_Y + 0.4, tile.z, ev.color, 12);
      } else if (ev.type === 'AUCTION_SPOTLIGHT') {
        const tile = BOARD_LAYOUT[ev.spaceIndex];
        this.cameraGoal = {
          position: new THREE.Vector3(tile.x - tile.inwardX * 8, 9.5, tile.z - tile.inwardZ * 8),
          target: new THREE.Vector3(tile.x, BOARD_TOP_Y + 0.2, tile.z),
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

  private findPlayerSlot(state: GameState, playerId: string, spaceIndex: number) {
    const occupants = state.players.filter((p) => !p.bankrupt && p.position === spaceIndex);
    const slotIdx = Math.max(0, occupants.findIndex((p) => p.id === playerId));
    return getTokenSlotPosition(spaceIndex, slotIdx, Math.max(1, occupants.length));
  }

  private seatAllTokens(state: GameState) {
    for (const p of state.players) {
      if (p.bankrupt) continue;
      const entry = this.tokenMeshes.get(p.id);
      if (!entry) continue;
      const slot = this.findPlayerSlot(state, p.id, p.position);
      entry.group.position.set(slot.x, BOARD_TOP_Y + 0.012, slot.z);
      const isActive = p.id === this.activePlayerId;
      const s = isActive ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;
      entry.group.scale.set(s, s, s);
      entry.handle.pinSprite.position.set(0, isActive ? 1.32 : 1.18, 0);
      entry.handle.pinSprite.scale.set(isActive ? 0.54 : 0.44, isActive ? 0.54 : 0.44, 1);
      entry.handle.pinSprite.renderOrder = isActive ? 30 : 20;
    }
    this.updateActiveBeacon();
  }

  private updateActiveBeacon() {
    if (!this.activePlayerId) {
      this.activeBeacon.visible = false;
      return;
    }
    const entry = this.tokenMeshes.get(this.activePlayerId);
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
    const yaw1 = ((animSeed % 100) / 100 - 0.5) * 0.9;
    const yaw2 = (((animSeed >> 4) % 100) / 100 - 0.5) * 0.9;
    this.diceAnim = {
      die1,
      die2,
      elapsed: 0,
      duration: DICE_ROLL_DURATION,
      startQ1: this.dice1Obj.mesh.quaternion.clone(),
      startQ2: this.dice2Obj.mesh.quaternion.clone(),
      targetQ1: getDieTopQuaternion(die1, yaw1),
      targetQ2: getDieTopQuaternion(die2, yaw2),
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
    if (Math.hypot(dx, dy) > 6) return; // Dragged camera, not a click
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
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
      const radius = 26;
      this.camera.position.set(
        Math.sin(this.titleAngle) * radius,
        18.5,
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

    // Seeded 3D dice tumble animation
    if (this.diceAnim) {
      const d = this.diceAnim;
      d.elapsed += dt;
      const t = Math.min(1, d.elapsed / d.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const bounce = Math.abs(Math.sin(t * Math.PI * 3.1)) * (1 - t) * 3.8;
      const y = BOARD_TOP_Y + 0.54 + bounce;
      const spreadX = THREE.MathUtils.lerp(0.5, 0.9, easeOut);
      this.dice1Obj.mesh.position.set(-3.1 - spreadX, y, 3.9 + Math.sin(t * 9 + d.seedOffset) * (1 - t) * 0.9);
      this.dice2Obj.mesh.position.set(-3.1 + spreadX, y, 3.9 + Math.cos(t * 8 + d.seedOffset) * (1 - t) * 0.9);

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
        this.dice1Obj.mesh.position.set(-4.0, BOARD_TOP_Y + 0.54, 3.6);
        this.dice2Obj.mesh.position.set(-2.3, BOARD_TOP_Y + 0.54, 4.3);
        this.dice1Obj.mesh.quaternion.copy(d.targetQ1);
        this.dice2Obj.mesh.quaternion.copy(d.targetQ2);
        this.diceAnim = null;
        this.hopDelayTimer = Math.max(this.hopDelayTimer, DICE_SETTLE_PAUSE);
        this.spawnParticles(-3.15, BOARD_TOP_Y + 0.35, 3.95, '#D4A14A', 8);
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
        const baseScale = hop.playerId === this.activePlayerId ? TOKEN_ACTIVE_SCALE : TOKEN_REST_SCALE;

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
        this.updateActiveBeacon();
        active = true;
      }
    }

    // Fire movement-complete callback once dice tumble, settle pause, and every token hop finish
    if (this.movementInFlight && !this.diceAnim && this.hopDelayTimer <= 0 && this.hopQueue.length === 0) {
      this.movementInFlight = false;
      this.callbacks.onMovementComplete?.();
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
