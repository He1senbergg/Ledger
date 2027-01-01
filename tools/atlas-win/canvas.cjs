'use strict';
const koffi = require('koffi');

// SkiaSharp.NativeAssets.Win32 2.88.9. Only the Canvas2D operations used by Atlas.
function bindings(dllPath) {
  const sk = koffi.load(dllPath), gl = koffi.load('opengl32.dll');
  const api = {};
  for (const signature of `
    void *gr_glinterface_create_native_interface()
    void gr_glinterface_unref(void *)
    void *gr_direct_context_make_gl(void *)
    void gr_direct_context_reset_context(void *, uint32_t)
    void gr_direct_context_flush_and_submit(void *, bool)
    void gr_direct_context_free_gpu_resources(void *)
    void gr_direct_context_set_resource_cache_limit(void *, size_t)
    void gr_recording_context_unref(void *)
    void *gr_backendtexture_new_gl(int, int, bool, void *)
    void gr_backendtexture_delete(void *)
    void *sk_surface_new_backend_texture(void *, void *, int, int, int, void *, void *)
    void sk_surface_unref(void *)
    void *sk_surface_get_canvas(void *)
    void *sk_surface_new_image_snapshot(void *)
    bool sk_canvas_get_local_clip_bounds(void *, void *)
    void sk_canvas_clear(void *, uint32_t)
    int sk_canvas_save(void *)
    void sk_canvas_restore(void *)
    void sk_canvas_set_matrix(void *, void *)
    void sk_canvas_scale(void *, float, float)
    void sk_canvas_rotate_radians(void *, float)
    void sk_canvas_translate(void *, float, float)
    void sk_canvas_draw_path(void *, void *, void *)
    void sk_canvas_draw_rect(void *, void *, void *)
    void sk_canvas_draw_simple_text(void *, void *, size_t, int, float, float, void *, void *)
    void sk_canvas_draw_image_rect(void *, void *, void *, void *, void *)
    void sk_canvas_clip_path_with_operation(void *, void *, int, bool)
    void *sk_path_new()
    void sk_path_delete(void *)
    void sk_path_rewind(void *)
    void sk_path_add_poly(void *, void *, int, bool)
    void sk_path_add_circle(void *, float, float, float, int)
    void sk_path_add_rounded_rect(void *, void *, float, float, int)
    void sk_path_set_filltype(void *, int)
    bool sk_path_parse_svg_string(void *, str)
    void *sk_path_effect_create_dash(void *, int, float)
    void sk_path_effect_unref(void *)
    void *sk_paint_new()
    void sk_paint_delete(void *)
    void sk_paint_reset(void *)
    void sk_paint_set_style(void *, int)
    void sk_paint_set_antialias(void *, bool)
    void sk_paint_set_color(void *, uint32_t)
    void sk_paint_set_filter_quality(void *, int)
    void sk_paint_set_shader(void *, void *)
    void sk_paint_set_stroke_cap(void *, int)
    void sk_paint_set_stroke_join(void *, int)
    void sk_paint_set_stroke_width(void *, float)
    void sk_paint_set_path_effect(void *, void *)
    void sk_paint_set_imagefilter(void *, void *)
    void *sk_shader_new_linear_gradient(void *, void *, void *, int, int, void *)
    void *sk_shader_new_two_point_conical_gradient(void *, float, void *, float, void *, void *, int, int, void *)
    void sk_shader_unref(void *)
    void *sk_imagefilter_new_drop_shadow(float, float, float, float, uint32_t, void *, void *)
    void sk_imagefilter_unref(void *)
    void *sk_fontstyle_new(int, int, int)
    void sk_fontstyle_delete(void *)
    void *sk_typeface_create_from_name(str, void *)
    void sk_typeface_unref(void *)
    void *sk_font_new_with_values(void *, float, float, float)
    void sk_font_set_subpixel(void *, bool)
    void sk_font_set_linear_metrics(void *, bool)
    void sk_font_set_embedded_bitmaps(void *, bool)
    void sk_font_delete(void *)
    float sk_font_measure_text(void *, void *, size_t, int, void *, void *)
    void *sk_data_new_with_copy(void *, size_t)
    void sk_data_unref(void *)
    void *sk_image_new_from_encoded(void *)
    void sk_image_unref(void *)
    int sk_image_get_width(void *)
    int sk_image_get_height(void *)
    bool sk_image_read_pixels(void *, void *, void *, size_t, int, int, int)
    void glGenTextures(int, void *)
    void glDeleteTextures(int, void *)
    void glBindTexture(uint32_t, uint32_t)
    void glTexParameteri(uint32_t, uint32_t, int)
    void glTexImage2D(uint32_t, int, int, int, int, int, uint32_t, uint32_t, void *)
  `.trim().split(/\s*\n\s*/)) {
    const name = signature.match(/(\w+)\(/)[1];
    api[name] = (name.startsWith('gl') ? gl : sk).func(signature);
  }
  return api;
}

function checked(handle, detail) {
  if (!handle) throw new Error('Skia 无法创建' + detail);
  return handle;
}

const RGBA8888 = 4, GRAY8 = 11;
function decodeImage(sk, bytes, gray) {
  const encoded = checked(sk.sk_data_new_with_copy(bytes, bytes.byteLength), '图像数据');
  const image = sk.sk_image_new_from_encoded(encoded);
  sk.sk_data_unref(encoded);
  checked(image, '地形图像');
  try {
    const width = sk.sk_image_get_width(image), height = sk.sk_image_get_height(image);
    const stride = width * (gray ? 1 : 4);
    const data = Buffer.allocUnsafe(height * stride);
    // SKImageInfoNative starts with a null colorspace pointer (two 32-bit words on x64).
    const info = new Int32Array([0, 0, width, height, gray ? GRAY8 : RGBA8888, gray ? 1 : 3]);
    if (!sk.sk_image_read_pixels(image, info, data, stride, 0, 0, 1))
      throw new Error('Skia 地形解码失败');
    return {width, height, data};
  } finally {
    sk.sk_image_unref(image);
  }
}

function color(css, opacity = 1) {
  if (css === 'transparent') return 0;
  let rgb, alpha = 255;
  if (css[0] === '#') {
    rgb = Number.parseInt(css.slice(1, 7), 16);
    if (css.length === 9) alpha = Number.parseInt(css.slice(7), 16);
  } else {
    const [r, g, b, a] = css.slice(5, -1).split(',').map(Number);
    rgb = (r << 16) | (g << 8) | b;
    alpha = a * 255;
  }
  return ((Math.round(alpha * opacity) << 24) | rgb) >>> 0;
}

function gradient(points) {
  const colors = [], positions = [];
  return {
    addColorStop(t, css) { positions.push(t); colors.push(color(css)); },
    shader(sk) {
      const stops = [new Uint32Array(colors), new Float32Array(positions), colors.length, 0, null];
      if (points.length === 4) return sk.sk_shader_new_linear_gradient(new Float32Array(points), ...stops);
      const [x, y, r, u, v, s] = points;
      return sk.sk_shader_new_two_point_conical_gradient(
        new Float32Array([x, y]), r, new Float32Array([u, v]), s, ...stops);
    }
  };
}

function rect(x, y, width, height) {
  return new Float32Array([x, y, x + width, y + height]);
}

// Buffer geographic vertices per contour. Calling into native code per vertex
// would cross the JS boundary hundreds of thousands of times per frame.
class Path2D {
  constructor(svg) {
    this.svg = svg;
    this.xy = new Float32Array(64);
    this.parts = [];
    this.reset();
  }
  reset() { this.start = this.end = this.parts.length = 0; }
  moveTo(x, y) { this.finish(false); this.lineTo(x, y); }
  lineTo(x, y) {
    if (this.end === this.xy.length) {
      const next = new Float32Array(this.end * 2);
      next.set(this.xy);
      this.xy = next;
    }
    this.xy[this.end++] = x;
    this.xy[this.end++] = y;
  }
  traceGlobeLine(vectors, cx, cy, R, sinL, cosL, sinB, cosB) {
    this.finish(false);
    for (let i = 0; i < vectors.length; i++) {
      const v = vectors[i], x = v[0], y = v[1], z = v[2];
      if (x * cosL * cosB + y * sinB + z * sinL * cosB < 0) {
        this.finish(false);
        continue;
      }
      const h = -x * sinL + z * cosL, vert = -x * cosL * sinB + y * cosB - z * sinL * sinB;
      this.lineTo(cx + R * h, cy - R * vert);
    }
  }
  finish(closed) {
    // Consecutive contours share offsets. Negative ends mark closed contours.
    if (this.end > this.start) this.parts.push(closed ? -this.end : this.end);
    this.start = this.end;
  }
  closePath() { this.finish(true); }
  arc(x, y, r, start, end) {
    if (start !== 0 || end !== Math.PI * 2) throw new Error('仅支持整圆');
    this.finish(false);
    this.parts.push(['circle', x, y, r]);
  }
  roundRect(x, y, w, h, r) {
    this.finish(false);
    this.parts.push(['rect', rect(x, y, w, h), r]);
  }
  rect(x, y, w, h) { this.roundRect(x, y, w, h, 0); }
  build(sk, path, bounds) {
    sk.sk_path_rewind(path);
    if (this.svg && !sk.sk_path_parse_svg_string(path, this.svg)) throw new Error('交通工具路径无效');
    this.finish(false);
    let start = 0;
    for (const part of this.parts) {
      if (typeof part !== 'number') {
        if (part[0] === 'circle') sk.sk_path_add_circle(path, part[1], part[2], part[3], 0);
        else sk.sk_path_add_rounded_rect(path, part[1], part[2], part[2], 0);
        continue;
      }
      const end = Math.abs(part);
      if (bounds && part > 0 && end - start >= 10) this.addVisibleLines(sk, path, start, end, bounds);
      else sk.sk_path_add_poly(path, this.xy.subarray(start, end), (end - start) / 2, part < 0);
      start = end;
    }
  }
  addVisibleLines(sk, path, start, end, [left, top, right, bottom]) {
    // Both endpoints beyond the same edge imply the entire segment is outside.
    let last = 0;
    for (let i = start; i < end; i += 2) {
      const x = this.xy[i], y = this.xy[i + 1];
      const side = (x < left ? 1 : x > right ? 2 : 0) | (y < top ? 4 : y > bottom ? 8 : 0);
      if (last & side) {
        if (i - start > 2) sk.sk_path_add_poly(path, this.xy.subarray(start, i), (i - start) / 2, false);
        start = i;
      }
      last = side;
    }
    if (end - start > 2) sk.sk_path_add_poly(path, this.xy.subarray(start, end), (end - start) / 2, false);
  }
}

const TEXTURE_2D = 0x0de1, RGBA8 = 0x8058;
function createCanvasKit(dllPath) {
  const sk = bindings(dllPath);
  const iface = checked(sk.gr_glinterface_create_native_interface(), 'OpenGL 接口');
  const gpu = sk.gr_direct_context_make_gl(iface);
  sk.gr_glinterface_unref(iface);
  checked(gpu, 'OpenGL 上下文');
  sk.gr_direct_context_set_resource_cache_limit(gpu, 48 * 1024 * 1024);
  let draws = 0;
  const paint = sk.sk_paint_new(), path = sk.sk_path_new();
  const targets = new Map(), fonts = new Map();
  let disposed = false;
  function reset() {
    if (disposed) throw new Error('Skia 已释放');
    sk.gr_direct_context_reset_context(gpu, 0xffffffff);
  }
  function target(canvas) {
    if (disposed) throw new Error('Skia 已释放');
    if (targets.has(canvas)) return targets.get(canvas);
    const {width, height} = canvas;
    const id = new Uint32Array(1);
    sk.glGenTextures(1, id);
    sk.glBindTexture(TEXTURE_2D, id[0]);
    sk.glTexParameteri(TEXTURE_2D, 0x2801, 0x2601);
    sk.glTexParameteri(TEXTURE_2D, 0x2800, 0x2601);
    sk.glTexParameteri(TEXTURE_2D, 0x2802, 0x812f);
    sk.glTexParameteri(TEXTURE_2D, 0x2803, 0x812f);
    sk.glTexImage2D(TEXTURE_2D, 0, RGBA8, width, height, 0, 0x1908, 0x1401, null);
    reset();
    const info = new Uint32Array([TEXTURE_2D, id[0], RGBA8]);
    const texture = sk.gr_backendtexture_new_gl(width, height, false, info);
    // Top-left surface origin gives v=0 at the top. Pixels are premultiplied RGBA.
    const surface = texture && sk.sk_surface_new_backend_texture(gpu, texture, 0, 0, RGBA8888, null, null);
    if (texture) sk.gr_backendtexture_delete(texture);
    if (!surface) {
      sk.glDeleteTextures(1, id);
      throw new Error(`Skia 无法分配 ${width}×${height} 的 GPU 画布`);
    }
    const handle = sk.sk_surface_get_canvas(surface);
    sk.sk_canvas_clear(handle, 0);
    const entry = {id, surface, handle};
    targets.set(canvas, entry);
    return entry;
  }
  function release(canvas) {
    const entry = targets.get(canvas);
    if (!entry) return;
    sk.sk_surface_unref(entry.surface);
    sk.glDeleteTextures(1, entry.id);
    targets.delete(canvas);
  }
  function getFont(css) {
    if (fonts.has(css)) return fonts.get(css);
    const [, weight, size] = css.match(/^(?:(bold|\d+) )?([\d.]+)px/);
    const style = sk.sk_fontstyle_new(weight === 'bold' ? 700 : Number(weight || 400), 5, 0);
    const face = sk.sk_typeface_create_from_name('Microsoft YaHei UI', style);
    sk.sk_fontstyle_delete(style);
    checked(face, '微软雅黑字体');
    const font = sk.sk_font_new_with_values(face, Number(size), 1, 0);
    sk.sk_typeface_unref(face);
    checked(font, '文字画笔');
    sk.sk_font_set_subpixel(font, true);
    sk.sk_font_set_linear_metrics(font, true);
    sk.sk_font_set_embedded_bitmaps(font, false);
    fonts.set(css, font);
    return font;
  }
  function createCanvas(width = 300, height = 150) {
    const stack = [];
    const canvas = {
      style: {}, remove() {}, setAttribute() {},
      get width() { return width; },
      get height() { return height; },
      set width(value) { width = value; resize(); },
      set height(value) { height = value; resize(); },
      getContext(kind) { return kind === '2d' ? ctx : null; },
      cloneNode() { return createCanvas(width, height); }
    };
    const handle = () => target(canvas).handle;
    const current = new Path2D();
    const defaults = {
      fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1,
      lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', dash: [],
      textAlign: 'start', font: '10px sans-serif',
      shadowColor: 'transparent', shadowOffsetY: 0, shadowBlur: 0
    };
    function resize() {
      release(canvas);
      stack.length = 0;
      current.reset();
      Object.assign(ctx, defaults);
    }
    function brush(stroke) {
      const css = stroke ? ctx.strokeStyle : ctx.fillStyle;
      sk.sk_paint_reset(paint);
      sk.sk_paint_set_antialias(paint, true);
      if (typeof css === 'string') sk.sk_paint_set_color(paint, color(css, ctx.globalAlpha));
      else {
        const shader = checked(css.shader(sk), '渐变');
        sk.sk_paint_set_color(paint, color('#ffffff', ctx.globalAlpha));
        sk.sk_paint_set_shader(paint, shader);
        sk.sk_shader_unref(shader);
      }
      if (stroke) {
        sk.sk_paint_set_style(paint, 1);
        sk.sk_paint_set_stroke_width(paint, ctx.lineWidth);
        sk.sk_paint_set_stroke_cap(paint, {butt: 0, round: 1, square: 2}[ctx.lineCap]);
        sk.sk_paint_set_stroke_join(paint, {miter: 0, round: 1, bevel: 2}[ctx.lineJoin]);
        if (ctx.dash.length) {
          const effect = sk.sk_path_effect_create_dash(new Float32Array(ctx.dash), ctx.dash.length, 0);
          sk.sk_paint_set_path_effect(paint, effect);
          sk.sk_path_effect_unref(effect);
        }
      }
      return paint;
    }
    function makePath(p, rule, stroke) {
      if (typeof p === 'string') { rule = p; p = current; }
      let bounds;
      // Keep joins and antialiasing outside the clip. Dashes need the full path
      // length to determine their phase and fills need their original winding.
      if (stroke && p.end > 512 && !ctx.dash.length) {
        bounds = new Float32Array(4);
        sk.sk_canvas_get_local_clip_bounds(handle(), bounds);
        const pad = 4 * ctx.lineWidth + 2;
        bounds[0] -= pad; bounds[1] -= pad;
        bounds[2] += pad; bounds[3] += pad;
      }
      p.build(sk, path, bounds);
      sk.sk_path_set_filltype(path, rule === 'evenodd' ? 1 : 0);
      return path;
    }
    function text(value, x, y, maxWidth, stroke) {
      const font = getFont(ctx.font);
      const bytes = Buffer.from(String(value), 'utf16le');
      const width = sk.sk_font_measure_text(font, bytes, bytes.length, 1, null, null);
      if (x === undefined) return {width};
      const compressed = width > maxWidth;
      const h = handle();
      if (compressed) {
        sk.sk_canvas_save(h);
        sk.sk_canvas_translate(h, x, y);
        sk.sk_canvas_scale(h, maxWidth / width, 1);
        x = y = 0;
      }
      if (ctx.textAlign === 'center') x -= width / 2;
      sk.sk_canvas_draw_simple_text(h, bytes, bytes.length, 1, x, y, font, brush(stroke));
      if (compressed) sk.sk_canvas_restore(h);
    }
    const ctx = {
      canvas, ...defaults,
      save() {
        const state = {};
        for (const key of Object.keys(defaults)) state[key] = ctx[key];
        stack.push(state);
        sk.sk_canvas_save(handle());
      },
      restore() {
        if (!stack.length) return;
        Object.assign(ctx, stack.pop());
        sk.sk_canvas_restore(handle());
      },
      setTransform(a, b, c, d, x, y) {
        sk.sk_canvas_set_matrix(handle(), new Float32Array([a, c, x, b, d, y, 0, 0, 1]));
      },
      translate(x, y) { sk.sk_canvas_translate(handle(), x, y); },
      rotate(radians) { sk.sk_canvas_rotate_radians(handle(), radians); },
      scale(x, y) { sk.sk_canvas_scale(handle(), x, y); },
      createLinearGradient(...args) { return gradient(args); },
      createRadialGradient(...args) { return gradient(args); },
      setLineDash(dash) { ctx.dash = dash; },
      clearRect() { sk.sk_canvas_clear(handle(), 0); },
      fillRect(x, y, w, h) { sk.sk_canvas_draw_rect(handle(), rect(x, y, w, h), brush(false)); },
      beginPath() { current.reset(); },
      fill(p = current, rule) { sk.sk_canvas_draw_path(handle(), makePath(p, rule), brush(false)); },
      stroke(p = current) { sk.sk_canvas_draw_path(handle(), makePath(p, null, true), brush(true)); },
      clip(p = current, rule) { sk.sk_canvas_clip_path_with_operation(handle(), makePath(p, rule), 1, true); },
      measureText(value) { return text(value); },
      fillText(value, x, y, w) { text(value, x, y, w, false); },
      strokeText(value, x, y, w) { text(value, x, y, w, true); },
      drawImage(source, x, y, w = source.width, h = source.height) {
        const image = checked(sk.sk_surface_new_image_snapshot(target(source).surface), '交通工具图像');
        try {
          sk.sk_paint_reset(paint);
          sk.sk_paint_set_antialias(paint, true);
          sk.sk_paint_set_filter_quality(paint, 1);
          if (ctx.shadowBlur) {
            const sigma = ctx.shadowBlur / 2;
            const shadow = checked(sk.sk_imagefilter_new_drop_shadow(
              0, ctx.shadowOffsetY, sigma, sigma, color(ctx.shadowColor), null, null), '交通工具阴影');
            sk.sk_paint_set_imagefilter(paint, shadow);
            sk.sk_imagefilter_unref(shadow);
          }
          sk.sk_canvas_draw_image_rect(handle(), image, null, rect(x, y, w, h), paint);
        } finally {
          sk.sk_image_unref(image);
        }
      }
    };
    for (const name of ['traceGlobeLine', 'moveTo', 'lineTo', 'closePath', 'arc', 'rect', 'roundRect'])
      ctx[name] = current[name].bind(current);
    return canvas;
  }
  return {
    createCanvas, Path2D, reset,
    decodeImage(bytes, gray = false) { return decodeImage(sk, bytes, gray); },
    layers(...canvases) {
      const textures = canvases.map(canvas => target(canvas).id[0]);
      // Reprojected coastlines create new GPU paths every frame. Drop unused
      // scratch buffers without blocking CPU submission on every purge.
      const purge = ++draws % 30 === 0;
      sk.gr_direct_context_flush_and_submit(gpu, false);
      if (purge) sk.gr_direct_context_free_gpu_resources(gpu);
      return textures;
    },
    flush(canvas) {
      const {id} = target(canvas);
      reset();
      sk.gr_direct_context_flush_and_submit(gpu, false);
      return id[0];
    },
    dispose() {
      if (disposed) return;
      reset();
      sk.gr_direct_context_flush_and_submit(gpu, true);
      for (const canvas of targets.keys()) release(canvas);
      for (const font of fonts.values()) sk.sk_font_delete(font);
      sk.sk_path_delete(path);
      sk.sk_paint_delete(paint);
      sk.gr_recording_context_unref(gpu);
      disposed = true;
    }
  };
}

module.exports = {createCanvasKit};
