'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {openGL} = require('./gl.cjs');
const {createCanvasKit} = require('./canvas.cjs');
const {drawVehicle} = require('../../atlas/vehicles.mjs');
const dll = process.argv[2];
if (!dll) throw Error('Usage: node test-canvas.cjs libSkiaSharp.dll');

const size = 256, gl = openGL(size, size);
let kit;
try {
  gl.graphics();
  kit = createCanvasKit(path.resolve(dll));
  globalThis.Path2D = kit.Path2D;
  globalThis.document = {createElement: () => kit.createCanvas()};
  const canvas = kit.createCanvas(), ctx = canvas.getContext('2d');
  canvas.width = canvas.height = size;
  const pixels = Buffer.alloc(size * size * 4);
  const readTexture = require('koffi').load('opengl32.dll')
    .func('void glGetTexImage(uint, int, uint, uint, void *)');
  function read() {
    const {g} = gl;
    g.bindTexture(g.TEXTURE_2D, kit.flush(canvas));
    readTexture(g.TEXTURE_2D, 0, g.RGBA, g.UNSIGNED_BYTE, pixels);
    assert.equal(g.getError(), 0);
    kit.reset();
  }
  function pixel(x, y) {
    const i = (size * y + x) * 4;
    return [...pixels.subarray(i, i + 4)];
  }

  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.fillStyle = '#ff000080';
  ctx.save();
  ctx.beginPath();
  ctx.rect(10, 10, 90, 90);
  ctx.arc(50, 50, 10, 0, Math.PI * 2);
  ctx.clip('evenodd');
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();
  read();
  assert.deepEqual(pixel(40, 40), [128, 0, 0, 128], 'premultiplied RGBA');
  assert.deepEqual(pixel(40, 215), [0, 0, 0, 0], 'top-left origin');
  assert.deepEqual(pixel(100, 100), [0, 0, 0, 0], 'even-odd clip');

  ctx.clearRect(0, 0, 128, 128);
  const poly = new Path2D();
  poly.moveTo(20, 20);
  poly.lineTo(80, 20);
  poly.lineTo(80, 80);
  poly.lineTo(20, 80);
  poly.closePath();
  ctx.fillStyle = '#00ffff';
  ctx.globalAlpha = .5;
  ctx.fill(poly, 'evenodd');
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#ff0000';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.stroke(poly);
  read();
  assert.deepEqual(pixel(100, 100), [0, 128, 128, 128]);
  assert.deepEqual(pixel(45, 40), [255, 0, 0, 255]);
  assert.deepEqual(pixel(59, 40), [0, 128, 128, 128], 'dash gap');

  ctx.setLineDash([]);
  ctx.font = '600 13px system-ui,sans-serif';
  assert.equal(ctx.measureText('测试').width, 26);
  for (const mode of ['plane','bus','shinkansen','highspeed','emu','ferry','metro','train','car','walk','unknown']) {
    ctx.clearRect(0, 0, 128, 128);
    drawVehicle(ctx, mode, 64, 64, 0);
    read();
    assert.equal(pixel(128, 128)[3], 255, mode);
    assert.deepEqual(pixel(0, 0), [0, 0, 0, 0]);
  }
  assert.throws(() => kit.decodeImage(Buffer.from('invalid')));
  console.log(gl.renderer, 'Atlas Canvas2D passed');
} finally {
  kit?.dispose();
  gl.close();
}
