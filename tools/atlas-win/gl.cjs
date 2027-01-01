'use strict';
const ffi = require('koffi');

// Two shared contexts keep Skia's cached state independent of the globe shader.
function openGL(width, height) {
  const win = ffi.load('user32.dll'), gdi = ffi.load('gdi32.dll'), lib = ffi.load('opengl32.dll');
  const hwnd = win.func('void* CreateWindowExW(uint, str16, str16, uint, int,int,int,int, void*,void*,void*,void*)')(
    0, 'STATIC', 'Atlas', 0x80000000, 0, 0, 1, 1, null, null, null, null);
  if (!hwnd) throw Error('无法创建离屏窗口');
  const dc = win.func('void* GetDC(void*)')(hwnd);
  const pfd = Buffer.alloc(40);
  pfd.writeUInt16LE(40); pfd.writeUInt16LE(1,2);
  pfd.writeUInt32LE(0x24,4); // DRAW_TO_WINDOW | SUPPORT_OPENGL
  pfd[9] = 32; pfd[16] = 8;
  const format = gdi.func('int ChoosePixelFormat(void*,void*)')(dc,pfd);
  if (!format || !gdi.func('int SetPixelFormat(void*,int,void*)')(dc,format,pfd)) throw Error('无法配置 OpenGL');
  const make = lib.func('void* wglCreateContext(void*)');
  const use = lib.func('int wglMakeCurrent(void*,void*)');
  const canvas = make(dc), globe = make(dc);
  if (!canvas || !globe || !lib.func('int wglShareLists(void*,void*)')(canvas,globe)) throw Error('无法共享 GPU 纹理');
  let current;
  function switchTo(ctx) {
    if (ctx === current) return;
    if (!use(dc,ctx)) throw Error('无法激活 GPU 上下文');
    current = ctx;
  }
  switchTo(globe);
  const renderer = lib.func('str glGetString(uint)')(0x1f01);
  if (!/NVIDIA/i.test(renderer)) throw Error('当前 OpenGL 显卡为 '+renderer+'，请在 Windows 图形设置中为随包 node.exe 选择 NVIDIA 高性能显卡');
  const proc = lib.func('void* wglGetProcAddress(str)');
  function bind(name, args, result='void') {
    const ptr = proc('gl'+name);
    if (!ptr) return lib.func('gl'+name,result,args);
    const proto = ffi.proto(result,args);
    return (...values) => ffi.call(ptr,proto,...values);
  }
  const u='uint', i='int', f='float', p='void*';
  const g = {
    TEXTURE_2D:3553, TEXTURE0:33984, TEXTURE_WRAP_S:10242, TEXTURE_WRAP_T:10243,
    TEXTURE_MAG_FILTER:10240, TEXTURE_MIN_FILTER:10241, CLAMP_TO_EDGE:33071, LINEAR:9729, NEAREST:9728,
    MAX_TEXTURE_SIZE:3379, MAX_VIEWPORT_DIMS:3386, RGBA:6408, LUMINANCE:6409, UNSIGNED_BYTE:5121,
    TRIANGLE_STRIP:5, FLOAT:5126, ARRAY_BUFFER:34962, STATIC_DRAW:35044, COLOR_BUFFER_BIT:16384,
    FRAGMENT_SHADER:35632, VERTEX_SHADER:35633, COMPILE_STATUS:35713, LINK_STATUS:35714, NO_ERROR:0,
    drawingBufferWidth:width, drawingBufferHeight:height,
    getExtension:()=>null, isContextLost:()=>false
  };
  for (const [name,args] of Object.entries({
    UseProgram:[u],AttachShader:[u,u],CompileShader:[u],LinkProgram:[u],ActiveTexture:[u],BindTexture:[u,u],
    TexParameteri:[u,u,i], BindBuffer:[u,u], VertexAttribPointer:[u,i,u,'bool',i,'intptr_t'], EnableVertexAttribArray:[u],
    Uniform1f:[i,f],Uniform1i:[i,i],Uniform2f:[i,f,f],Uniform4f:[i,f,f,f,f],Viewport:[i,i,i,i],
    Clear:[u],ClearColor:[f,f,f,f],DrawArrays:[u,i,i]
  })) g[name[0].toLowerCase()+name.slice(1)] = bind(name,args);
  g.createShader = bind('CreateShader',[u],u);
  g.createProgram = bind('CreateProgram',[],u);
  g.getUniformLocation = bind('GetUniformLocation',[u,'str'],i);
  g.getAttribLocation = bind('GetAttribLocation',[u,'str'],i);
  g.getError = bind('GetError',[],u);
  function generate(name) {
    const gen=bind('Gen'+name,[i,p]);
    return () => { const out = new Uint32Array(1); gen(1,out); return out[0]; };
  }
  g.createBuffer = generate('Buffers');
  g.createTexture = generate('Textures');
  const del=bind('DeleteTextures',[i,p]);
  g.deleteTexture = id=>del(1,new Uint32Array([id]));
  const upload = bind('BufferData',[u,'intptr_t',p,u]);
  g.bufferData = (target,data,usage)=>upload(target,data.byteLength,data,usage);
  const integer = bind('GetIntegerv',[u,p]);
  g.getParameter = key=>{
    const values = new Int32Array(2);
    integer(key,values);
    return key===g.MAX_VIEWPORT_DIMS ? values : values[0];
  };
  const shaderSource = bind('ShaderSource',[u,i,'const char **',p]);
  g.shaderSource = (id,source)=>shaderSource(id,1,['#version 130\n'+source.replace('precision highp float;','')],null);
  for (const kind of ['Shader','Program']) {
    const get=bind('Get'+kind+'iv',[u,u,p]), log=bind('Get'+kind+'InfoLog',[u,i,p,p]);
    g['get'+kind+'Parameter']=(id,key)=>{const a=new Int32Array(1);get(id,key,a);return a[0];};
    g['get'+kind+'InfoLog']=id=>{
      const buf=Buffer.alloc(4096);
      log(id,buf.length,null,buf);
      return buf.toString().split('\0')[0];
    };
  }
  const image = bind('TexImage2D',[u,i,i,i,i,i,u,u,p]);
  const sub = bind('TexSubImage2D',[u,i,i,i,i,i,u,u,p]);
  g.texImage2D = (...a)=>{
    if (a.length===9) return image(...a);
    const [target,level,internal,fmt,type,img]=a;
    image(target,level,internal,img.width,img.height,0,fmt,type,img.data);
  };
  g.texSubImage2D = (...a)=>{
    if (a.length===9) return sub(...a);
    const [target,level,x,y,fmt,type,img]=a;
    sub(target,level,x,y,img.width,img.height,fmt,type,img.data);
  };
  const bindFbo=bind('BindFramebuffer',[u,u]);
  const genFbo=generate('Framebuffers');
  function layer() {
    const texture=g.createTexture(), buffer=genFbo();
    g.bindTexture(g.TEXTURE_2D,texture);
    image(g.TEXTURE_2D,0,32856,width,height,0,g.RGBA,g.UNSIGNED_BYTE,null);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
    bindFbo(36160,buffer);
    bind('FramebufferTexture2D',[u,u,u,u,i])(36160,36064,g.TEXTURE_2D,texture,0);
    if (bind('CheckFramebufferStatus',[u],u)(36160)!==36053) throw Error('GPU 帧缓冲分配失败');
    return {texture,buffer};
  }
  const result=layer(), earth=layer();
  const program=g.createProgram();
  function attach(type,source) {
    const shader=g.createShader(type);
    g.shaderSource(shader,source);
    g.compileShader(shader);
    if (!g.getShaderParameter(shader,g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(shader));
    g.attachShader(program,shader);
  }
  attach(g.VERTEX_SHADER,'void main(){gl_Position=vec4((gl_VertexID&1)*2-1,(gl_VertexID&2)-1,0.,1.);}');
  attach(g.FRAGMENT_SHADER,[
    'uniform sampler2D sky, glow, world, labels;',
    'vec4 over(vec4 a,vec4 b){return a+b*(1.-a.a);}',
    'void main(){ivec2 p=ivec2(gl_FragCoord.xy);',
    'vec4 back=over(texelFetch(glow,p,0),texelFetch(sky,p,0));',
    'vec4 land=texelFetch(world,ivec2(p.x,'+(height-1)+'-p.y),0);',
    'gl_FragColor=over(texelFetch(labels,p,0),over(land,back));}'
  ].join('\n'));
  g.linkProgram(program);
  if (!g.getProgramParameter(program,g.LINK_STATUS)) throw Error(g.getProgramInfoLog(program));
  g.useProgram(program);
  ['sky','glow','world','labels'].forEach((name,n)=>g.uniform1i(g.getUniformLocation(program,name),6+n));
  const read = bind('ReadPixels',[i,i,i,i,u,u,p]);
  const fence=bind('FenceSync',[u,u],p), wait=bind('WaitSync',[p,u,'uint64_t']);
  const release=bind('DeleteSync',[p]), flush=bind('Flush',[]);
  function transfer(to) {
    const sync=fence(0x9117,0);
    if(!sync)throw Error('GPU 同步失败');
    flush();
    switchTo(to);
    wait(sync,0,0xffffffffffffffffn);
    release(sync);
  }
  const check=()=>{const error=g.getError();if(error)throw Error('OpenGL 错误 '+error);};
  check();
  return {
    g,renderer,texture:result.texture,
    isTerrain:()=>current===globe,
    graphics:()=>switchTo(canvas),terrain:()=>switchTo(globe),
    compose(sky,glow,labels,earthProgram) {
      transfer(globe);
      check();
      bindFbo(36160,result.buffer);
      g.useProgram(program);
      [sky,glow,earth.texture,labels].forEach((tex,n)=>{
        g.activeTexture(g.TEXTURE0+6+n);
        g.bindTexture(g.TEXTURE_2D,tex);
      });
      g.drawArrays(g.TRIANGLE_STRIP,0,4);
      flush();
      g.useProgram(earthProgram);
      bindFbo(36160,earth.buffer);
      check();
    },
    finishFrame:()=>transfer(canvas),
    readPixels(buffer) {
      if(buffer.length!==width*height*4) throw Error('Invalid readback size');
      bindFbo(36160,result.buffer);
      read(0,0,width,height,g.RGBA,g.UNSIGNED_BYTE,buffer);
      bindFbo(36160,earth.buffer);
      check();
    },
    close(){
      use(null,null);
      const destroy=lib.func('int wglDeleteContext(void*)');
      destroy(globe);destroy(canvas);
      win.func('int ReleaseDC(void*,void*)')(hwnd,dc);
      win.func('int DestroyWindow(void*)')(hwnd);
    }
  };
}
module.exports={openGL};
