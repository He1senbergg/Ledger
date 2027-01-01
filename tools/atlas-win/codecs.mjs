// The encoder writes one complete access unit per packet, in display order.
function bits(bytes) {
  let pos = 0;
  function read(n = 1) {
    if (pos + n > bytes.length * 8) throw Error('视频参数不完整');
    let value = 0;
    for (let i = 0; i < n; i++, pos++)
      value = value * 2 + ((bytes[pos >> 3] >> (7 - (pos & 7))) & 1);
    return value;
  }
  function ue() {
    let zeros = 0;
    while (!read()) if (++zeros > 31) throw Error('视频参数越界');
    return 2 ** zeros - 1 + read(zeros);
  }
  return {read, ue};
}

function rbsp(nal, start) {
  const out = [];
  for (let i = start; i < nal.length; i++) {
    if (i >= start + 2 && nal[i] === 3 && !nal[i - 1] && !nal[i - 2]) continue;
    out.push(nal[i]);
  }
  return Buffer.from(out);
}

function sized(nal) {
  if (!nal?.length || nal.length > 65535) throw Error('缺少视频参数集或长度无效');
  return [nal.length >> 8, nal.length & 255, ...nal];
}

function avcC(sps, pps) {
  if (!sps || sps.length < 4) throw Error('缺少 AVC SPS');
  const config = [1, sps[1], sps[2], sps[3], 255, 225, ...sized(sps), 1, ...sized(pps)];
  if ([100, 110, 122, 144].includes(sps[1])) {
    const {ue, read} = bits(rbsp(sps, 4));
    ue();
    const chroma = ue();
    if (chroma === 3) read();
    config.push(0xfc | chroma, 0xf8 | ue(), 0xf8 | ue(), 0);
  }
  return Uint8Array.from(config);
}

function hvcC(vps, sps, pps) {
  if (!sps || sps.length < 15) throw Error('缺少 HEVC SPS');
  const body = rbsp(sps, 2);
  const layers = (body[0] >> 1) & 7, nested = body[0] & 1;
  const {read, ue} = bits(body.subarray(13));
  // Skip optional sub-layer profile_tier_level fields before the SPS dimensions.
  const flags = Array.from({length: layers}, () => [read(), read()]);
  if (layers) read(2 * (8 - layers));
  for (const [profile, level] of flags) {
    if (profile) read(88);
    if (level) read(8);
  }
  ue();
  const chroma = ue();
  if (chroma === 3) read();
  ue(); ue();
  if (read()) for (let i = 0; i < 4; i++) ue();
  const lumaDepth = ue(), chromaDepth = ue();
  // The 12 general profile/tier, compatibility, constraint and level bytes
  // have the same layout in profile_tier_level and hvcC.
  const config = [1, ...body.subarray(1, 13), 0xf0, 0, 0xfc, 0xfc | chroma,
    0xf8 | lumaDepth, 0xf8 | chromaDepth, 0, 0, ((layers + 1) << 3) | (nested << 2) | 3, 3];
  for (const [i, nal] of [vps, sps, pps].entries())
    config.push(0x80 | (32 + i), 0, 1, ...sized(nal));
  return Uint8Array.from(config);
}

function av1C(payload, sequence) {
  const {read, ue} = bits(payload);
  const profile = read(3);
  read(); // still_picture
  const reduced = read();
  let level, tier = 0;
  if (reduced) level = read(5);
  else {
    let delayBits = 0;
    if (read()) {
      read(64);
      if (read()) ue(); // equal_picture_interval, followed by UVLC
      if (read()) {
        delayBits = read(5) + 1;
        read(42);
      }
    }
    const initialDelay = read(), count = read(5) + 1;
    for (let i = 0; i < count; i++) {
      read(12);
      const opLevel = read(5), opTier = opLevel > 7 ? read() : 0;
      if (!i) { level = opLevel; tier = opTier; }
      if (delayBits && read()) read(delayBits * 2 + 1);
      if (initialDelay && read()) read(4);
    }
  }
  const widthBits = read(4) + 1, heightBits = read(4) + 1;
  read(widthBits + heightBits);
  if (!reduced && read()) read(7);
  read(3);
  if (!reduced) {
    read(4);
    const orderHint = read();
    if (orderHint) read(2);
    const chooseScreenContentTools = read();
    const screenContentTools = chooseScreenContentTools || read();
    if (screenContentTools) {
      const chooseIntegerMv = read();
      if (!chooseIntegerMv) read();
    }
    if (orderHint) read(3);
  }
  read(3);
  const high = read(), twelve = profile === 2 && high ? read() : 0;
  const mono = profile === 1 ? 0 : read();
  const rgb = read() && read(24) === 0x010d00;
  let x = 1, y = 1, position = 0;
  if (!mono) {
    if (rgb) x = y = 0;
    else {
      read(); // color_range
      if (profile === 1) x = y = 0;
      if (profile === 2) {
        x = twelve ? read() : 1;
        y = twelve && x ? read() : 0;
      }
      if (x && y) position = read(2);
    }
  }
  return Uint8Array.from([0x81, (profile << 5) | level, (tier << 7) | (high << 6) |
    (twelve << 5) | (mono << 4) | (x << 3) | (y << 2) | position, 0, ...sequence]);
}

function av1Packet(bytes, first) {
  let pos = 0, description, frame = false;
  const parts = [];
  while (pos < bytes.length) {
    const start = pos, header = bytes[pos++], type = (header >> 3) & 15;
    if ((header & 0x81) || !(header & 2)) throw Error('无效的 AV1 OBU');
    if (header & 4) pos++;
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      if (pos >= bytes.length || shift >= 56) throw Error('AV1 OBU 长度无效');
      const b = bytes[pos++];
      length += (b & 127) * 2 ** shift;
      if (!(b & 128)) break;
    }
    const end = pos + length;
    if (end > bytes.length) throw Error('AV1 OBU 不完整');
    const obu = bytes.subarray(start, end);
    if (type === 1 && first) description = av1C(bytes.subarray(pos, end), obu);
    if (type === 3 || type === 6) frame = true;
    if (type !== 2) parts.push(obu);
    pos = end;
  }
  if (!frame || (first && !description)) throw Error('缺少 AV1 帧或序列头');
  return {data: Buffer.concat(parts), description};
}

const marker = Buffer.from([0, 0, 1]);
export function packFrame(codec, bytes, key, first) {
  if (first && !key) throw Error('首帧非关键帧');
  if (codec === 'av1') return av1Packet(bytes, first);
  if (codec !== 'avc' && codec !== 'hevc') throw Error('未知视频编码');
  const hevc = codec === 'hevc', params = [], parts = [];
  let frame = false;
  for (let pos = bytes.indexOf(marker); pos !== -1;) {
    const start = pos + 3;
    pos = bytes.indexOf(marker, start);
    let end = pos === -1 ? bytes.length : pos;
    while (end > start && !bytes[end - 1]) end--;
    const nal = bytes.subarray(start, end);
    if (!nal.length) continue;
    const type = hevc ? (nal[0] >> 1) & 63 : nal[0] & 31;
    if (type === (hevc ? 35 : 9)) continue;
    if (hevc ? type >= 32 && type <= 34 : type === 7 || type === 8) {
      params[type - (hevc ? 32 : 7)] = nal;
      continue;
    }
    if (hevc ? type < 32 : type === 1 || type === 5) frame = true;
    const size = Buffer.allocUnsafe(4);
    size.writeUInt32BE(nal.length);
    parts.push(size, nal);
  }
  if (!frame) throw Error('视频帧不完整');
  const description = first ? (hevc ? hvcC(...params) : avcC(...params)) : undefined;
  return {data: Buffer.concat(parts), description};
}
