import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { canPlayCard } from '../uno/deck';
import type { UnoCard, UnoClientView } from '../uno/types';
import { UNO_3D_COLOR_HEX, UnoTextureCache } from './unoTextures';

const CARD_W = 1.05;
const CARD_H = 1.56;
const CARD_D = 0.024;
const TABLE_RADIUS = 7.4;

export interface Uno3DCallbacks {
  onPlayCard: (card: UnoCard) => void;
  onDrawCard: () => void;
  onWebGLContextLost?: () => void;
}

interface HandCardMesh {
  card: UnoCard;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  playable: boolean;
  selected: boolean;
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
  private drawHitMesh: THREE.Mesh;
  private discardPileGroup = new THREE.Group();
  private opponentsGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private glowRingMat: THREE.MeshBasicMaterial;
  private arrowRingMesh: THREE.Mesh;
  private arrowRingMat: THREE.MeshBasicMaterial;

  private handEntries: HandCardMesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private hoveredCardId: string | null = null;
  private hoveredDraw = false;
  private pointerDownPos = { x: 0, y: 0 };

  private currentDirection: 1 | -1 = 1;
  private targetGlowColor = new THREE.Color(UNO_3D_COLOR_HEX.red);
  private isMyTurn = false;
  private canDrawNow = false;
  private selectedWildCardId: string | null = null;
  private disposed = false;
  private rafId = 0;
  private lastTime = 0;
  private resizeObs: ResizeObserver;

  private currentView: UnoClientView | null = null;
  private currentViewerId = '';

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
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#11151d');
    this.scene.fog = new THREE.Fog('#11151d', 18, 36);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 60);
    this.camera.position.set(0, 7.6, 10.7);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.45, 0.5);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 7.5;
    this.controls.maxDistance = 17;
    this.controls.minPolarAngle = 0.28;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minAzimuthAngle = -Math.PI * 0.35;
    this.controls.maxAzimuthAngle = Math.PI * 0.35;
    this.controls.enablePan = false;
    this.controls.update();

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.55;

    // Studio tabletop lighting
    const hemi = new THREE.HemisphereLight('#d9e4ff', '#1c2028', 0.9);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff5e0', 1.6);
    key.position.set(5, 13, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 30;
    const d = 10;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0008;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#7db2ff', 0.55);
    rim.position.set(-7, 7, -8);
    this.scene.add(rim);

    // Shared card geometry & base materials
    this.cardGeo = new THREE.BoxGeometry(CARD_W, CARD_D, CARD_H);
    this.edgeMat = new THREE.MeshStandardMaterial({
      color: '#eceef2',
      roughness: 0.48,
      metalness: 0.02,
    });
    this.backMat = new THREE.MeshStandardMaterial({
      map: this.textures.getCardBack(),
      roughness: 0.38,
      metalness: 0.05,
    });

    // Build round felt tabletop + dark wood & brass rail
    this.buildTable();

    // Active color glowing ring
    const ringGeo = new THREE.RingGeometry(2.38, 2.58, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.glowRingMat = new THREE.MeshBasicMaterial({
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    });
    const glowRing = new THREE.Mesh(ringGeo, this.glowRingMat);
    glowRing.position.set(0, 0.018, 0);
    this.scene.add(glowRing);

    // Rotating direction arrows ring
    const arrowGeo = new THREE.PlaneGeometry(6.3, 6.3);
    arrowGeo.rotateX(-Math.PI / 2);
    this.arrowRingMat = new THREE.MeshBasicMaterial({
      map: this.textures.getDirectionRingTexture(),
      color: this.targetGlowColor.clone(),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.arrowRingMesh = new THREE.Mesh(arrowGeo, this.arrowRingMat);
    this.arrowRingMesh.position.set(0, 0.022, 0);
    this.scene.add(this.arrowRingMesh);

    // Center draw pile & hit box
    this.drawPileGroup.position.set(-1.18, 0.02, -0.05);
    this.scene.add(this.drawPileGroup);

    const hitGeo = new THREE.BoxGeometry(CARD_W + 0.3, 0.85, CARD_H + 0.3);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.drawHitMesh = new THREE.Mesh(hitGeo, hitMat);
    this.drawHitMesh.position.set(-1.18, 0.38, -0.05);
    this.scene.add(this.drawHitMesh);

    // Center discard pile
    this.discardPileGroup.position.set(1.18, 0.02, -0.05);
    this.scene.add(this.discardPileGroup);

    this.scene.add(this.opponentsGroup);
    this.scene.add(this.handGroup);

    this.renderer.setSize(w, h);
    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);

    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private buildTable(): void {
    // Felt surface
    const feltGeo = new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.36, 64);
    const feltMat = new THREE.MeshStandardMaterial({
      map: this.textures.getTableFelt(),
      roughness: 0.92,
      metalness: 0.02,
    });
    const felt = new THREE.Mesh(feltGeo, feltMat);
    felt.position.y = -0.18;
    felt.receiveShadow = true;
    this.scene.add(felt);

    // Outer wood rim
    const rimGeo = new THREE.TorusGeometry(TABLE_RADIUS + 0.25, 0.4, 20, 72);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#20242d',
      roughness: 0.36,
      metalness: 0.35,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = 0.02;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // Inner brass accent ring
    const brassGeo = new THREE.TorusGeometry(TABLE_RADIUS - 0.14, 0.055, 12, 72);
    brassGeo.rotateX(Math.PI / 2);
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4a14a',
      roughness: 0.28,
      metalness: 0.85,
    });
    const brass = new THREE.Mesh(brassGeo, brassMat);
    brass.position.y = 0.04;
    this.scene.add(brass);

    // Subtle dark floor plane below table
    const floorGeo = new THREE.CircleGeometry(30, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#0e1117',
      roughness: 1,
      metalness: 0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.45;
    this.scene.add(floor);
  }

  private createCardMesh(card: UnoCard | null, faceUp: boolean, dimmed = false): THREE.Mesh {
    const faceMat = card
      ? new THREE.MeshStandardMaterial({
          map: this.textures.getCardFace(card),
          roughness: 0.32,
          metalness: 0.04,
          color: dimmed ? '#8f96a3' : '#ffffff',
        })
      : this.backMat;

    // BoxGeometry faces: +x, -x, +y (top), -y (bottom), +z, -z
    const materials = faceUp
      ? [this.edgeMat, this.edgeMat, faceMat, this.backMat, this.edgeMat, this.edgeMat]
      : [this.edgeMat, this.edgeMat, this.backMat, faceMat, this.edgeMat, this.edgeMat];

    const mesh = new THREE.Mesh(this.cardGeo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if (child instanceof THREE.Mesh) {
        if (Array.isArray(child.material)) {
          for (const m of child.material) {
            if (m !== this.edgeMat && m !== this.backMat) m.dispose();
          }
        } else if (child.material !== this.edgeMat && child.material !== this.backMat) {
          child.material.dispose();
        }
        if (child.geometry !== this.cardGeo) {
          child.geometry.dispose();
        }
      } else if (child instanceof THREE.Sprite) {
        child.material.dispose();
      } else if (child instanceof THREE.Group) {
        this.clearGroup(child);
      }
    }
  }

  syncState(
    view: UnoClientView,
    viewerId: string,
    selectedWildCardId: string | null = null
  ): void {
    this.currentView = view;
    this.currentViewerId = viewerId;
    this.selectedWildCardId = selectedWildCardId;

    this.currentDirection = view.direction;
    this.targetGlowColor.set(UNO_3D_COLOR_HEX[view.activeColor]);

    const activeId = view.turnOrder[view.activePlayerIndex] ?? null;
    this.isMyTurn = view.phase === 'playing' && activeId === viewerId;
    this.canDrawNow = this.isMyTurn && !view.drawnCardId;

    this.rebuildDrawPile(view.drawCount);
    this.rebuildDiscardPile(view.recentDiscards);
    this.rebuildOpponents(view, viewerId, activeId);
    this.rebuildHand(view, selectedWildCardId);
  }

  private rebuildDrawPile(drawCount: number): void {
    this.clearGroup(this.drawPileGroup);
    const layers = Math.min(20, Math.max(0, Math.ceil(drawCount / 3)));
    for (let i = 0; i < layers; i++) {
      const mesh = this.createCardMesh(null, false);
      mesh.position.set(
        Math.sin(i * 1.7) * 0.012,
        i * (CARD_D + 0.004),
        Math.cos(i * 2.3) * 0.012
      );
      mesh.rotation.y = Math.sin(i * 1.1) * 0.03;
      this.drawPileGroup.add(mesh);
    }
  }

  private rebuildDiscardPile(discards: UnoCard[]): void {
    this.clearGroup(this.discardPileGroup);
    const shown = discards.slice(-6);
    shown.forEach((card, idx) => {
      // Deterministic scatter based on card id so cards don't jump on re-render
      let h = 0;
      for (let i = 0; i < card.id.length; i++) h = (h * 31 + card.id.charCodeAt(i)) | 0;
      const yaw = ((h % 100) / 100 - 0.5) * 0.42;
      const ox = (((h >> 4) % 100) / 100 - 0.5) * 0.14;
      const oz = (((h >> 8) % 100) / 100 - 0.5) * 0.14;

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
    const order = view.turnOrder.length > 0 ? view.turnOrder : view.players.map((p) => p.id);
    const myIdx = order.indexOf(viewerId);
    const orderedIds =
      myIdx === -1 ? order : [...order.slice(myIdx + 1), ...order.slice(0, myIdx)];
    const opponents = orderedIds
      .map((id) => view.players.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== viewerId));

    const n = opponents.length;
    if (n === 0) return;

    // Place opponents smoothly along the far semicircular arc around the table
    const arcRadius = 5.4;
    const minAngle = n === 1 ? Math.PI : Math.PI * 0.68;
    const maxAngle = n === 1 ? Math.PI : Math.PI * 1.32;

    opponents.forEach((opp, idx) => {
      // Angle 0 = +Z (player side), PI = -Z (straight across)
      const angle =
        n === 1 ? Math.PI : minAngle + (idx / (n - 1)) * (maxAngle - minAngle);
      const sx = Math.sin(angle) * arcRadius;
      const sz = Math.cos(angle) * arcRadius;

      const seat = new THREE.Group();
      seat.position.set(sx, 0, sz);
      // Face toward center (0, 0, 0)
      seat.lookAt(0, 0, 0);

      const isActive = opp.id === activePlayerId && view.phase === 'playing';
      const isCatchable = opp.id === view.unoCatchTargetId;
      const unoState: 'none' | 'uno' | 'catch' = isCatchable
        ? 'catch'
        : opp.handCount === 1 && opp.saidUno
          ? 'uno'
          : 'none';

      // Active turn glowing pad beneath opponent's hand
      if (isActive || isCatchable) {
        const padGeo = new THREE.RingGeometry(0.65, 1.05, 32);
        padGeo.rotateX(-Math.PI / 2);
        const padMat = new THREE.MeshBasicMaterial({
          color: isCatchable ? '#f43f5e' : '#f6c416',
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
        });
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.position.set(0, 0.03, 0);
        seat.add(pad);
      }

      // 3D fanned card-backs held upright facing the player
      const shownCount = Math.min(9, opp.handCount);
      for (let c = 0; c < shownCount; c++) {
        const t = shownCount === 1 ? 0 : (c / (shownCount - 1)) * 2 - 1;
        const cardMesh = this.createCardMesh(null, false);
        cardMesh.scale.set(0.68, 0.68, 0.68);
        cardMesh.position.set(
          t * Math.min(1.05, shownCount * 0.14),
          0.62 - Math.abs(t) * 0.06,
          c * 0.008
        );
        // Stand upright and tilt slightly back like a real held hand
        cardMesh.rotation.order = 'YXZ';
        cardMesh.rotation.x = Math.PI / 2 - 0.25;
        cardMesh.rotation.z = -t * 0.22;
        seat.add(cardMesh);
      }

      // Floating nameplate sprite above their cards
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
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(2.45, 0.7, 1);
      sprite.position.set(0, 1.85, 0.1);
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

    // Arrange player's hand like a curved arc held right in front of the camera
    const maxSpread = Math.min(9.2, Math.max(2.2, n * 0.88));
    const curveRadius = 11.5;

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
      const zCurve = 5.4 + (1 - Math.cos(t * 0.52)) * curveRadius * 0.16;
      const liftY = selected ? 1.98 : playable ? 1.62 : 1.38;
      // Stack slightly in depth so adjacent cards never z-fight
      const zDepth = zCurve + idx * 0.012;

      const mesh = this.createCardMesh(card, true, this.isMyTurn && !playable);
      mesh.scale.set(0.95, 0.95, 0.95);
      mesh.position.set(x, liftY, zDepth);

      // Angle faces cleanly toward the elevated camera like holding a hand of cards
      mesh.rotation.order = 'YXZ';
      mesh.rotation.x = Math.PI * 0.34;
      mesh.rotation.y = -t * 0.18;
      mesh.rotation.z = -t * 0.1;

      this.handGroup.add(mesh);
      this.handEntries.push({
        card,
        mesh,
        basePos: mesh.position.clone(),
        baseRot: mesh.rotation.clone(),
        playable,
        selected,
      });
    });
  }

  private updateRaycast(): void {
    this.raycaster.setFromCamera(this.pointer, this.camera);

    // 1. Check hand cards first (front-most)
    const handMeshes = this.handEntries.map((e) => e.mesh);
    const hits = this.raycaster.intersectObjects(handMeshes, false);
    if (hits.length > 0) {
      const hitMesh = hits[0].object;
      const entry = this.handEntries.find((e) => e.mesh === hitMesh);
      this.hoveredCardId = entry ? entry.card.id : null;
      this.hoveredDraw = false;
      this.renderer.domElement.style.cursor = entry?.playable ? 'pointer' : 'default';
      return;
    }

    this.hoveredCardId = null;

    // 2. Check draw pile
    if (this.canDrawNow) {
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
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    // Ignore drag-orbits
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
    // Slightly pull camera back on narrow portrait mobile screens so full hand fits
    if (w < 640) {
      this.camera.fov = 54;
    } else {
      this.camera.fov = 42;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // Smoothly lerp active color glow
    this.glowRingMat.color.lerp(this.targetGlowColor, dt * 6);
    this.arrowRingMat.color.lerp(this.targetGlowColor, dt * 6);
    this.arrowRingMesh.rotation.z -= this.currentDirection * dt * 0.35;
    this.arrowRingMesh.scale.x = THREE.MathUtils.lerp(
      this.arrowRingMesh.scale.x,
      this.currentDirection,
      dt * 8
    );

    // Smooth draw pile hover lift
    const drawTargetY = this.hoveredDraw && this.canDrawNow ? 0.14 : 0.02;
    this.drawPileGroup.position.y = THREE.MathUtils.lerp(
      this.drawPileGroup.position.y,
      drawTargetY,
      dt * 12
    );

    // Smooth hand card hover/selection lift
    for (const entry of this.handEntries) {
      const hovered = entry.card.id === this.hoveredCardId && entry.playable;
      const targetY = entry.basePos.y + (hovered ? 0.42 : 0);
      const targetScale = hovered || entry.selected ? 1.07 : 0.95;
      entry.mesh.position.y = THREE.MathUtils.lerp(entry.mesh.position.y, targetY, dt * 14);
      const s = THREE.MathUtils.lerp(entry.mesh.scale.x, targetScale, dt * 14);
      entry.mesh.scale.set(s, s, s);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  resetCamera(): void {
    this.camera.position.set(0, 7.6, 10.7);
    this.controls.target.set(0, 0.45, 0.5);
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
    this.cardGeo.dispose();
    this.edgeMat.dispose();
    this.backMat.dispose();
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
