import assert from 'node:assert/strict';
import { drawingTypes } from '@luxalgo/vela/plugin';
import { completeDragAnchors, registerUnifiedDragDrawingTools } from '../src/vela/drawingTools';

const stopWatching = registerUnifiedDragDrawingTools();
try {
  const types = drawingTypes();
  assert.ok(types.length >= 60, 'the complete native drawing catalogue should be registered');

  const clickOnly: string[] = [];
  const sticky: string[] = [];
  for (const meta of types) {
    const drawing = meta.create({ paneId: 'price' });
    const mode = drawing.placementMode();
    if (mode !== 'drag' && mode !== 'freehand') clickOnly.push(meta.type);
    if (meta.staysArmed !== false) sticky.push(meta.type);
    if (mode === 'drag') {
      const schema = drawing.anchorSchema();
      assert.equal(schema.min, 2, `${meta.type} should start with a drag anchor pair`);
      assert.equal(schema.max, 2, `${meta.type} should finish in one drag`);
    }
  }

  assert.deepEqual(clickOnly, [], 'no drawing tool should require multiple chart taps');
  assert.deepEqual(sticky, [], 'tools should return to select mode after one released gesture');

  const line = types.find((meta) => meta.type === 'trendline');
  assert.ok(line, 'trendline should remain available in the unified toolbar');
  const lineDrawing = line.create({ paneId: 'price' });
  lineDrawing.anchors = [
    { time: 1_000, price: 100 },
    { time: 2_000, price: 110 },
  ];
  lineDrawing.onPlaced({} as never);
  assert.deepEqual(lineDrawing.anchors, [
    { time: 1_000, price: 100 },
    { time: 2_000, price: 110 },
  ]);
  assert.equal(lineDrawing.anchorSchema().min, 2, 'saved drawings restore their native edit schema');

  const multi = [
    { time: 1_000, price: 100 },
    { time: 5_000, price: 110 },
  ];
  completeDragAnchors(multi, 5);
  assert.equal(multi.length, 5, 'multi-anchor tools should receive their required control points');
  assert.deepEqual(multi[0], { time: 1_000, price: 100 }, 'press location remains the first anchor');
  assert.deepEqual(multi[multi.length - 1], { time: 5_000, price: 110 }, 'release location remains the last anchor');
  assert.ok(multi.every((point) => Number.isFinite(point.time) && Number.isFinite(point.price)));

  const single = types.find((meta) => meta.type === 'vline');
  assert.ok(single, 'single-anchor tools remain available');
  const singleDrawing = single.create({ paneId: 'price' });
  singleDrawing.anchors = [
    { time: 1_000, price: 100 },
    { time: 2_000, price: 110 },
  ];
  singleDrawing.onPlaced({} as never);
  assert.equal(singleDrawing.anchors.length, 1, 'single-anchor tools keep their native anchor model');
  assert.deepEqual(
    singleDrawing.anchors[0],
    { time: 2_000, price: 110 },
    'single-anchor tools must be saved at the release position',
  );

  console.log(`PASS: ${types.length} drawing tools use drag-release placement or native freehand capture`);
} finally {
  stopWatching();
}
