import fs from 'node:fs';
import {Muxer,StreamTarget} from '../../atlas/mp4-muxer.mjs';

import {packFrame} from './codecs.mjs';

// Each NVENC output has a little-endian length and key flag. Pipe reads can
// split any field and reuse the same storage on the next read.
export async function* packets(chunks) {
  const header=Buffer.allocUnsafe(8);
  let target=header,used=0,key;
  for await (const chunk of chunks) {
    for(let offset=0;offset<chunk.length;){
      const n=chunk.copy(target,used,offset);
      used+=n;offset+=n;
      if(used<target.length)continue;
      used=0;
      if(target===header){
        const length=header.readUInt32LE(0);
        key=header.readUInt32LE(4);
        if(!length||length>32*1024*1024||key>1)throw Error('无效的视频包');
        target=Buffer.allocUnsafe(length);
      }else{
        yield {bytes:target,key:Boolean(key)};
        target=header;
      }
    }
  }
  if(used||target!==header)throw Error('视频包不完整');
}

export function mux(input,...args){return muxPackets(packets(input),...args);}

export async function muxPackets(input,output,{width,height,fps,codec='avc'},expected,signal) {
  const fd=fs.openSync(output,'wx');
  try {
    const target=new StreamTarget({chunked:true,chunkSize:1024*1024,onData(data,position){
      for(let offset=0;offset<data.length;){
        const n=fs.writeSync(fd,data,offset,data.length-offset,position+offset);
        if(!n)throw Error('写入 MP4 失败');
        offset+=n;
      }
    }});
    const writer=new Muxer({target,video:{codec,width,height,frameRate:fps},fastStart:'fragmented',minFragmentDuration:1});
    let frame=0;
    const time=n=>Math.round(n*1e6/fps);
    for await(const {bytes,key} of input){
      signal?.throwIfAborted();
      const {data,description}=packFrame(codec,bytes,key,frame===0);
      const meta=frame?undefined:{decoderConfig:{description,
        colorSpace:{primaries:'bt709',transfer:'iec61966-2-1',matrix:'bt709',fullRange:false}}};
      writer.addVideoChunkRaw(data,key?'key':'delta',time(frame),time(frame+1)-time(frame),meta);
      frame++;
    }
    if(!frame||(expected!==undefined&&frame!==expected))throw Error('输出帧数不符 '+frame+' / '+expected);
    writer.finalize();
    fs.fsyncSync(fd);
    return frame;
  } finally {fs.closeSync(fd);}
}
