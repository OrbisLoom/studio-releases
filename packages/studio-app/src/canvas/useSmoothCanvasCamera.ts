import { useCallback, useEffect, useRef, useState } from 'react';

export interface SmoothCameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface UseSmoothCanvasCameraOptions {
  storageKey: string;
  initial?: SmoothCameraState;
  minZoom?: number;
  maxZoom?: number;
  /**
   * Modes for plain mouse wheel / trackpad scroll (without Ctrl/Cmd):
   * - `'pan'`: two-finger trackpad & vertical wheel pan (`Shift+Wheel` pans horizontally), `Ctrl/Cmd+Wheel` zooms at cursor.
   * - `'zoom-or-trackpad-pan'`: two-finger horizontal/diagonal trackpad pans, vertical mouse wheel & `Ctrl/Cmd+Wheel` zoom smoothly at cursor.
   */
  wheelBehavior?: 'pan' | 'zoom-or-trackpad-pan';
  /**
   * Optional callback fired throttled / when camera settles (e.g. for generous viewport culling).
   */
  onCameraSettle?: (cam: SmoothCameraState) => void;
}

const persistedCameras = new Map<string, SmoothCameraState>();

function computeGridSteps(zoom: number): { minor: number; major: number } {
  let minor = 24 * zoom;
  while (minor < 14) minor *= 2;
  while (minor > 44) minor /= 2;
  return { minor, major: minor * 5 };
}

function applyGridDom(el: HTMLDivElement | null, cam: SmoothCameraState, lastZoomRef: { current: number }) {
  if (!el) return;
  const { minor, major } = computeGridSteps(cam.zoom);
  if (Math.abs(lastZoomRef.current - cam.zoom) > 1e-5) {
    lastZoomRef.current = cam.zoom;
    const minorPx = `${minor.toFixed(3)}px ${minor.toFixed(3)}px`;
    const majorPx = `${major.toFixed(3)}px ${major.toFixed(3)}px`;
    el.style.backgroundSize = `${minorPx}, ${majorPx}, ${majorPx}`;
  }
  const offsetX = (((cam.x + 240) % major) + major) % major;
  const offsetY = (((cam.y + 240) % major) + major) % major;
  el.style.transform = `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0)`;
}

function applyPlaneDom(el: HTMLDivElement | null, cam: SmoothCameraState) {
  if (!el) return;
  el.style.transform = `translate3d(${cam.x.toFixed(2)}px, ${cam.y.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;
}

export function useSmoothCanvasCamera({
  storageKey,
  initial = { x: 0, y: 0, zoom: 1 },
  minZoom = 0.32,
  maxZoom = 2.2,
  wheelBehavior = 'pan',
  onCameraSettle,
}: UseSmoothCanvasCameraOptions) {
  const initialCam = persistedCameras.get(storageKey) ?? initial;
  const camRef = useRef<SmoothCameraState>({ ...initialCam });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridLayerRef = useRef<HTMLDivElement | null>(null);
  const planeRef = useRef<HTMLDivElement | null>(null);
  const lastGridZoomRef = useRef<number>(-1);

  const [zoomPercent, setZoomPercent] = useState(() => Math.round(initialCam.zoom * 100));
  const [isPanning, setIsPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceHeldRef = useRef(false);

  const rafIdRef = useRef<number>(0);
  const settleTimerRef = useRef<number>(0);
  const suppressClickRef = useRef(false);
  const onCameraSettleRef = useRef(onCameraSettle);
  onCameraSettleRef.current = onCameraSettle;

  // Smooth wheel-zoom spring state
  const zoomSpringRef = useRef<{
    active: boolean;
    targetZoom: number;
    anchorLocalX: number;
    anchorLocalY: number;
    lastTs: number;
  }>({
    active: false,
    targetZoom: initialCam.zoom,
    anchorLocalX: 0,
    anchorLocalY: 0,
    lastTs: 0,
  });

  // Pointer pan gesture state (zero React state updates during move)
  const panSessionRef = useRef<{
    pointerId: number;
    downClientX: number;
    downClientY: number;
    origPanX: number;
    origPanY: number;
    engaged: boolean;
    startedOnCardOrButton: boolean;
    startedOnPureBackdrop: boolean;
    samples: Array<{ x: number; y: number; t: number }>;
  } | null>(null);

  const cancelAnimation = useCallback(() => {
    if (rafIdRef.current !== 0) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    zoomSpringRef.current.active = false;
  }, []);

  const scheduleSettle = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (settleTimerRef.current !== 0) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = 0;
      onCameraSettleRef.current?.({ ...camRef.current });
    }, 90);
  }, []);

  const syncZoomPercentIfNeeded = useCallback((zoom: number) => {
    const pct = Math.round(zoom * 100);
    setZoomPercent((prev) => (prev === pct ? prev : pct));
  }, []);

  const commitDom = useCallback(
    (next: SmoothCameraState, notifySettle = false) => {
      camRef.current = next;
      persistedCameras.set(storageKey, next);
      applyPlaneDom(planeRef.current, next);
      applyGridDom(gridLayerRef.current, next, lastGridZoomRef);
      syncZoomPercentIfNeeded(next.zoom);
      if (notifySettle) {
        scheduleSettle();
      }
    },
    [storageKey, syncZoomPercentIfNeeded, scheduleSettle],
  );

  // Initialize DOM transforms on mount
  useEffect(() => {
    applyPlaneDom(planeRef.current, camRef.current);
    applyGridDom(gridLayerRef.current, camRef.current, lastGridZoomRef);
    return () => {
      cancelAnimation();
      if (settleTimerRef.current !== 0 && typeof window !== 'undefined') {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, [cancelAnimation]);

  // Spacebar pan modifier + suppress synthetic click right after pan drag
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      e.preventDefault();
      spaceHeldRef.current = true;
      setSpaceHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };
    const onWindowBlur = () => {
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };
    const onClickCapture = (e: MouseEvent) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('click', onClickCapture, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('click', onClickCapture, true);
    };
  }, []);

  const startZoomSpring = useCallback(
    (nextTargetZoom: number, anchorLocalX: number, anchorLocalY: number) => {
      const clamped = Math.min(maxZoom, Math.max(minZoom, nextTargetZoom));
      const sp = zoomSpringRef.current;
      sp.targetZoom = clamped;
      sp.anchorLocalX = anchorLocalX;
      sp.anchorLocalY = anchorLocalY;
      if (sp.active) return;
      cancelAnimation();
      sp.active = true;
      sp.lastTs = performance.now();

      const step = (now: number) => {
        if (!sp.active) return;
        const dt = Math.min(48, Math.max(1, now - sp.lastTs));
        sp.lastTs = now;
        const cur = camRef.current;
        const diff = sp.targetZoom - cur.zoom;
        const worldX = (sp.anchorLocalX - cur.x) / cur.zoom;
        const worldY = (sp.anchorLocalY - cur.y) / cur.zoom;

        if (Math.abs(diff) < 0.0008) {
          sp.active = false;
          rafIdRef.current = 0;
          commitDom(
            {
              zoom: sp.targetZoom,
              x: sp.anchorLocalX - worldX * sp.targetZoom,
              y: sp.anchorLocalY - worldY * sp.targetZoom,
            },
            true,
          );
          onCameraSettleRef.current?.({ ...camRef.current });
          return;
        }

        const alpha = 1 - Math.exp(-dt / 34);
        const nextZoom = cur.zoom + diff * alpha;
        commitDom(
          {
            zoom: nextZoom,
            x: sp.anchorLocalX - worldX * nextZoom,
            y: sp.anchorLocalY - worldY * nextZoom,
          },
          false,
        );
        rafIdRef.current = requestAnimationFrame(step);
      };
      rafIdRef.current = requestAnimationFrame(step);
    },
    [minZoom, maxZoom, cancelAnimation, commitDom],
  );

  // Non-passive native wheel handler for silky 0-rerender zoom & two-finger trackpad pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-canvas-scroll-lock]')) return;
      if (target && target.tagName === 'TEXTAREA' && target.scrollHeight > target.clientHeight) {
        return;
      }

      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      const pixelDeltaY = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 320 : e.deltaY;
      const pixelDeltaX = e.deltaMode === 1 ? e.deltaX * 18 : e.deltaMode === 2 ? e.deltaX * 320 : e.deltaX;

      const wantsZoom =
        e.ctrlKey ||
        e.metaKey ||
        (wheelBehavior === 'zoom-or-trackpad-pan' && !e.shiftKey && Math.abs(pixelDeltaX) < 1);

      if (wantsZoom) {
        const isTrackpadPinch = (e.ctrlKey || e.metaKey) && Math.abs(pixelDeltaY) < 42 && e.deltaMode === 0;
        if (isTrackpadPinch) {
          cancelAnimation();
          const cur = camRef.current;
          const factor = Math.exp(-pixelDeltaY * 0.0095);
          const nextZoom = Math.min(maxZoom, Math.max(minZoom, cur.zoom * factor));
          const worldX = (localX - cur.x) / cur.zoom;
          const worldY = (localY - cur.y) / cur.zoom;
          commitDom(
            {
              zoom: nextZoom,
              x: localX - worldX * nextZoom,
              y: localY - worldY * nextZoom,
            },
            true,
          );
        } else {
          const baseZoom = zoomSpringRef.current.active ? zoomSpringRef.current.targetZoom : camRef.current.zoom;
          const factor = Math.exp(-pixelDeltaY * 0.0018);
          startZoomSpring(baseZoom * factor, localX, localY);
        }
        return;
      }

      // Pan mode (trackpad 2D glide or Shift+Wheel horizontal or vertical wheel)
      cancelAnimation();
      const cur = camRef.current;
      const dx = e.shiftKey && Math.abs(pixelDeltaX) < 1 ? pixelDeltaY : pixelDeltaX;
      const dy = e.shiftKey && Math.abs(pixelDeltaX) < 1 ? 0 : pixelDeltaY;
      commitDom(
        {
          zoom: cur.zoom,
          x: cur.x - dx,
          y: cur.y - dy,
        },
        true,
      );
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [minZoom, maxZoom, wheelBehavior, cancelAnimation, commitDom, startZoomSpring]);

  const startInertia = useCallback(
    (vx: number, vy: number) => {
      cancelAnimation();
      let curVx = vx;
      let curVy = vy;
      let lastTs = performance.now();

      const step = (now: number) => {
        const dt = Math.min(40, Math.max(1, now - lastTs));
        lastTs = now;
        const decay = Math.pow(0.89, dt / 16.667);
        curVx *= decay;
        curVy *= decay;

        if (Math.hypot(curVx, curVy) < 0.035) {
          rafIdRef.current = 0;
          onCameraSettleRef.current?.({ ...camRef.current });
          return;
        }

        const cur = camRef.current;
        commitDom(
          {
            zoom: cur.zoom,
            x: cur.x + curVx * dt,
            y: cur.y + curVy * dt,
          },
          false,
        );
        rafIdRef.current = requestAnimationFrame(step);
      };

      rafIdRef.current = requestAnimationFrame(step);
    },
    [cancelAnimation, commitDom],
  );

  const animateCameraTo = useCallback(
    (target: SmoothCameraState, durationMs = 200) => {
      cancelAnimation();
      const clampedTarget: SmoothCameraState = {
        x: target.x,
        y: target.y,
        zoom: Math.min(maxZoom, Math.max(minZoom, target.zoom)),
      };
      if (durationMs <= 0 || typeof window === 'undefined') {
        commitDom(clampedTarget, true);
        onCameraSettleRef.current?.({ ...clampedTarget });
        return;
      }
      const start = { ...camRef.current };
      const t0 = performance.now();

      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / durationMs);
        // Cubic ease-out
        const ease = 1 - Math.pow(1 - p, 3);
        const next: SmoothCameraState = {
          x: start.x + (clampedTarget.x - start.x) * ease,
          y: start.y + (clampedTarget.y - start.y) * ease,
          zoom: start.zoom + (clampedTarget.zoom - start.zoom) * ease,
        };
        commitDom(next, false);
        if (p < 1) {
          rafIdRef.current = requestAnimationFrame(step);
        } else {
          rafIdRef.current = 0;
          onCameraSettleRef.current?.({ ...clampedTarget });
        }
      };

      rafIdRef.current = requestAnimationFrame(step);
    },
    [minZoom, maxZoom, cancelAnimation, commitDom],
  );

  const zoomBy = useCallback(
    (factor: number, centerOffsetX = 0) => {
      const el = containerRef.current;
      const vw = el?.clientWidth || 1280;
      const vh = el?.clientHeight || 760;
      const cx = centerOffsetX + (vw - centerOffsetX) / 2;
      const cy = vh / 2;
      const baseZoom = zoomSpringRef.current.active ? zoomSpringRef.current.targetZoom : camRef.current.zoom;
      startZoomSpring(baseZoom * factor, cx, cy);
    },
    [startZoomSpring],
  );

  const beginPanSession = useCallback(
    (
      e: React.PointerEvent<HTMLDivElement>,
      opts?: {
        immediate?: boolean;
        startedOnCardOrButton?: boolean;
        startedOnPureBackdrop?: boolean;
      },
    ) => {
      cancelAnimation();
      const immediate = opts?.immediate ?? true;
      const now = performance.now();
      panSessionRef.current = {
        pointerId: e.pointerId,
        downClientX: e.clientX,
        downClientY: e.clientY,
        origPanX: camRef.current.x,
        origPanY: camRef.current.y,
        engaged: immediate,
        startedOnCardOrButton: Boolean(opts?.startedOnCardOrButton),
        startedOnPureBackdrop: Boolean(opts?.startedOnPureBackdrop),
        samples: [{ x: e.clientX, y: e.clientY, t: now }],
      };
      if (immediate) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic test events
        }
        setIsPanning(true);
      }
    },
    [cancelAnimation],
  );

  const updatePanSession = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const sess = panSessionRef.current;
      if (!sess || sess.pointerId !== e.pointerId) return false;
      const dx = e.clientX - sess.downClientX;
      const dy = e.clientY - sess.downClientY;

      if (!sess.engaged) {
        if (Math.hypot(dx, dy) < 5) return false;
        sess.engaged = true;
        suppressClickRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        setIsPanning(true);
      } else if (sess.startedOnCardOrButton && Math.hypot(dx, dy) >= 4) {
        suppressClickRef.current = true;
      }

      const now = performance.now();
      sess.samples.push({ x: e.clientX, y: e.clientY, t: now });
      while (sess.samples.length > 5 && now - sess.samples[0]!.t > 75) {
        sess.samples.shift();
      }

      commitDom(
        {
          zoom: camRef.current.zoom,
          x: sess.origPanX + dx,
          y: sess.origPanY + dy,
        },
        false,
      );
      return true;
    },
    [commitDom],
  );

  const endPanSession = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, onPureBackdropClick?: () => void) => {
      const sess = panSessionRef.current;
      if (!sess || sess.pointerId !== e.pointerId) return;
      panSessionRef.current = null;

      if (sess.engaged) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        setIsPanning(false);
      }

      const totalDist = Math.hypot(e.clientX - sess.downClientX, e.clientY - sess.downClientY);
      if (totalDist < 4 && sess.startedOnPureBackdrop) {
        onPureBackdropClick?.();
      }

      if (!sess.engaged || totalDist < 6) {
        onCameraSettleRef.current?.({ ...camRef.current });
        return;
      }

      // Compute flick velocity over the last ~65ms window; zero out if pointer paused > 50ms before release
      const now = performance.now();
      const last = sess.samples[sess.samples.length - 1];
      if (!last || now - last.t > 52 || sess.samples.length < 2) {
        onCameraSettleRef.current?.({ ...camRef.current });
        return;
      }
      let first = sess.samples[0]!;
      for (let i = sess.samples.length - 2; i >= 0; i--) {
        const s = sess.samples[i]!;
        if (last.t - s.t <= 68) {
          first = s;
        } else {
          break;
        }
      }
      const dt = last.t - first.t;
      if (dt >= 6) {
        const vx = Math.max(-2.6, Math.min(2.6, (last.x - first.x) / dt));
        const vy = Math.max(-2.6, Math.min(2.6, (last.y - first.y) / dt));
        if (Math.hypot(vx, vy) >= 0.14) {
          startInertia(vx, vy);
          return;
        }
      }
      onCameraSettleRef.current?.({ ...camRef.current });
    },
    [startInertia],
  );

  return {
    containerRef,
    gridLayerRef,
    planeRef,
    camRef,
    spaceHeldRef,
    zoomPercent,
    isPanning,
    spaceHeld,
    commitDom,
    animateCameraTo,
    zoomBy,
    cancelAnimation,
    beginPanSession,
    updatePanSession,
    endPanSession,
  };
}
