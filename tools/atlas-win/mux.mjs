import fs from 'node:fs';
import {Muxer,StreamTarget} from '../../atlas/mp4-muxer.mjs';

// Annex B start codes may span file reads. The encoder emits AUD and no B-frames.
export async function* units(chunks) {
  let pending=Buffer.alloc(0);
  const marker=Buffer.from([0,0,1]);
  for await (const chunk of chunks) {
    const bytes=Buffer.concat([pending,chunk]);
    let start=0;
    for(let n=bytes.indexOf(marker);n!==-1;n=bytes.indexOf(marker,start)){
      let end=n;
      while(end>start&&bytes[end-1]===0)end--;
      if(end>start)yield bytes.subarray(start,end);
      start=n+3;
    }
    pending=bytes.subarray(start);
    if(pending.length>32*1024*1024)throw Error('无效的 H.264 数据');
  }
  if(pending.length)yield pending;
}

function description(sps,pps) {
  if(!sps||!pps||sps.length<4||sps.length>65535||pps.length>65535)throw Error('缺少 H.264 参数');
  const field=n=>[n>>8,n&255];
  return Uint8Array.from([1,sps[1],sps[2],sps[3],255,225,...field(sps.length),...sps,1,...field(pps.length),...pps]);
}

export async function mux(input,output,{width,height,fps},expected,signal) {
  const fd=fs.openSync(output,'wx');
  try {
    const target=new StreamTarget({chunked:true,chunkSize:1024*1024,onData(data,position){
      for(let offset=0;offset<data.length;){
        const n=fs.writeSync(fd,data,offset,data.length-offset,position+offset);
        if(!n)throw Error('写入 MP4 失败');
        offset+=n;
      }
    }});
    const writer=new Muxer({target,video:{codec:'avc',width,height,frameRate:fps},fastStart:'fragmented',minFragmentDuration:1});
    let frame=0,sps,pps,key=false,slices=false,parts=[];
    const time=n=>Math.round(n*1e6/fps);
    function emit(){
      if(!slices)return;
      if(!frame&&!key)throw Error('首帧非关键帧');
      const meta=frame?undefined:{decoderConfig:{description:description(sps,pps),
        colorSpace:{primaries:'bt709',transfer:'iec61966-2-1',matrix:'bt709',fullRange:false}}};
      writer.addVideoChunkRaw(Buffer.concat(parts),key?'key':'delta',time(frame),time(frame+1)-time(frame),meta);
      frame++;
      parts=[];key=slices=false;
    }
    for await(const nal of units(fs.createReadStream(input,{highWaterMark:1024*1024,signal}))){
      const type=nal[0]&31;
      if(type===9){emit();continue;}
      if(type===7){sps=nal;continue;}
      if(type===8){pps=nal;continue;}
      if(type===5)key=true;
      if(type===1||type===5)slices=true;
      const size=Buffer.alloc(4);
      size.writeUInt32BE(nal.length);
      parts.push(size,nal);
    }
    emit();
    if(frame!==expected||!frame)throw Error('输出帧数不符 '+frame+' / '+expected);
    writer.finalize();
    fs.fsyncSync(fd);
  } finally {fs.closeSync(fd);}
}
