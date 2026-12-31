import { useEffect, useRef } from 'react';
import type { CameraPreset, GameEvent, GameState, GraphicsTier } from '../game/types';
import { VibePolyStage } from '../three/VibePolyStage';

interface BoardStageCanvasProps {
  gameState: GameState;
  events: GameEvent[];
  eventVersion: number;
  debtHighlightIndices: number[];
  heldTokenPositions?: Record<string, number>;
  graphicsTier: GraphicsTier;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  titleOrbit: boolean;
  selectedSpaceIndex?: number | null;
  autoFollowMove?: boolean;
  fastMode?: boolean;
  onSelectSpace: (spaceIndex: number) => void;
  onWebGLContextLost: () => void;
  onMovementComplete?: () => void;
}

export function BoardStageCanvas({
  gameState,
  events,
  eventVersion,
  debtHighlightIndices,
  heldTokenPositions = {},
  graphicsTier,
  cameraPreset,
  cameraTrigger,
  titleOrbit,
  selectedSpaceIndex = null,
  autoFollowMove = true,
  fastMode = false,
  onSelectSpace,
  onWebGLContextLost,
  onMovementComplete,
}: BoardStageCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<VibePolyStage | null>(null);
  const callbacksRef = useRef({ onSelectSpace, onWebGLContextLost, onMovementComplete });
  const lastEventVersionRef = useRef(0);

  callbacksRef.current = { onSelectSpace, onWebGLContextLost, onMovementComplete };

  // Mount Three.js renderer ONCE; never tear down on React state updates
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const stage = new VibePolyStage(el, graphicsTier, {
      onSelectSpace: (idx) => callbacksRef.current.onSelectSpace(idx),
      onWebGLContextLost: () => callbacksRef.current.onWebGLContextLost(),
      onMovementComplete: () => callbacksRef.current.onMovementComplete?.(),
    });
    stageRef.current = stage;
    stage.setTitleOrbit(titleOrbit);
    stage.setAutoFollowMove(autoFollowMove);
    stage.setFastMode(fastMode);
    stage.syncState(gameState, [], debtHighlightIndices, heldTokenPositions);
    if (!titleOrbit && cameraPreset !== 'overview') {
      stage.setCameraPreset(cameraPreset, true);
    }

    return () => {
      stage.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const freshEvents = eventVersion > lastEventVersionRef.current ? events : [];
    lastEventVersionRef.current = eventVersion;
    stage.syncState(gameState, freshEvents, debtHighlightIndices, heldTokenPositions);
  }, [gameState, events, eventVersion, debtHighlightIndices, heldTokenPositions]);

  useEffect(() => {
    stageRef.current?.setGraphicsTier(graphicsTier);
  }, [graphicsTier]);

  useEffect(() => {
    if (cameraTrigger > 0) {
      stageRef.current?.setCameraPreset(cameraPreset);
    }
  }, [cameraPreset, cameraTrigger]);

  useEffect(() => {
    stageRef.current?.setTitleOrbit(titleOrbit);
  }, [titleOrbit]);

  useEffect(() => {
    stageRef.current?.setSelectedSpace(selectedSpaceIndex);
  }, [selectedSpaceIndex]);

  useEffect(() => {
    stageRef.current?.setAutoFollowMove(autoFollowMove);
  }, [autoFollowMove]);

  useEffect(() => {
    stageRef.current?.setFastMode(fastMode);
  }, [fastMode]);

  return (
    <div
      ref={mountRef}
      data-testid="three-board-canvas"
      className="fixed inset-0 w-full h-full z-0 touch-none"
      aria-label="Interactive 3D VibePoly board"
    />
  );
}
