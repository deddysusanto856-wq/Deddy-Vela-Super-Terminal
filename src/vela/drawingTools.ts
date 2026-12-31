import {
  drawingTypes,
  onDrawingTypesChange,
  registerDrawingType,
  type DrawingTypeMeta,
} from '@luxalgo/vela/plugin';
import type { DrawingPoint, Projector } from '@luxalgo/vela/plugin';

const DRAG_HINT = 'Press and drag from the start point to the end point, then release to save.';
const FREEHAND_HINT = 'Press and drag to draw the stroke, then release to save.';

const wrappedFactories = new WeakSet<Function>();
let applyingRegistryChanges = false;
let stopWatchingRegistry: (() => void) | null = null;

/** Fill the intermediate control points required by native multi-anchor tools. */
export function completeDragAnchors(anchors: DrawingPoint[], requiredCount: number): void {
  if (anchors.length < 2 || !Number.isFinite(requiredCount)) return;
  const targetCount = Math.max(2, Math.floor(requiredCount));
  if (anchors.length >= targetCount) return;

  const start = anchors[0];
  const end = anchors[anchors.length - 1];
  if (!start || !end) return;

  const priceSpan = end.price - start.price;
  const amplitude = Math.max(
    Math.abs(priceSpan) * 0.22,
    Math.abs(start.price) * 0.00015,
    1e-8,
  );
  const missing = targetCount - anchors.length;
  const intermediates: DrawingPoint[] = [];

  for (let index = 1; index <= missing; index += 1) {
    const ratio = index / (missing + 1);
    const direction = index % 2 === 1 ? 1 : -1;
    intermediates.push({
      time: start.time + (end.time - start.time) * ratio,
      price:
        start.price +
        priceSpan * ratio +
        Math.sin(Math.PI * ratio) * amplitude * direction,
    });
  }

  // Keep the pressed and released positions as the first and last anchors.
  anchors.splice(1, 0, ...intermediates);
}

function wrapDrawingFactory(meta: DrawingTypeMeta): DrawingTypeMeta {
  const originalCreate = meta.create;
  if (wrappedFactories.has(originalCreate as unknown as Function)) return meta;

  const probe = originalCreate({ paneId: 'price' });
  const nativeMode = probe.placementMode();
  const isFreehand = nativeMode === 'freehand';
  const isAlreadyDrag = nativeMode === 'drag';

  const create: DrawingTypeMeta['create'] = (init) => {
    const drawing = originalCreate(init);
    if (isFreehand || isAlreadyDrag) return drawing;

    const originalSchema = drawing.anchorSchema.bind(drawing);
    const sourceSchema = originalSchema();
    const slots = sourceSchema.slots ?? [];
    const dragSchema = {
      min: 2,
      max: 2,
      slots: [
        slots[0] ?? { role: 'start', free: 'both' as const },
        slots[1] ?? { role: 'finish', free: 'both' as const },
      ],
    };
    const originalOnPlaced = drawing.onPlaced.bind(drawing);
    let placementComplete = false;

    drawing.anchorSchema = () => (placementComplete ? originalSchema() : dragSchema);
    drawing.placementMode = () => 'drag';
    drawing.onPlaced = (projector: Projector) => {
      if (sourceSchema.min <= 1 && sourceSchema.max <= 1) {
        const releasePoint = drawing.anchors[drawing.anchors.length - 1];
        if (releasePoint) {
          drawing.anchors.splice(0, drawing.anchors.length, releasePoint);
        }
      } else if (sourceSchema.min > 2) {
        completeDragAnchors(drawing.anchors, sourceSchema.min);
      }
      placementComplete = true;
      originalOnPlaced(projector);
    };

    return drawing;
  };

  wrappedFactories.add(create as unknown as Function);
  return {
    ...meta,
    create,
    staysArmed: false,
    placementHint: isFreehand ? FREEHAND_HINT : DRAG_HINT,
  };
}

function applyUnifiedPlacementToRegistry(): void {
  if (applyingRegistryChanges) return;
  applyingRegistryChanges = true;
  try {
    for (const meta of drawingTypes()) {
      if (wrappedFactories.has(meta.create as unknown as Function)) continue;
      registerDrawingType(wrapDrawingFactory(meta));
    }
  } finally {
    applyingRegistryChanges = false;
  }
}

/** Normalize every registered Vela tool to one drag-release or freehand gesture. */
export function registerUnifiedDragDrawingTools(): () => void {
  applyUnifiedPlacementToRegistry();
  if (!stopWatchingRegistry) {
    stopWatchingRegistry = onDrawingTypesChange(() => applyUnifiedPlacementToRegistry());
  }
  return () => {
    stopWatchingRegistry?.();
    stopWatchingRegistry = null;
  };
}
