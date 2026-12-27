// Bundled into the financial module only. No native object is exposed to web content.

// The native refresh prompt also protects an in-flight save or unconfirmed sync.
window.ledgerSaving=()=>!!(busy||saving||state?.syncBatch);

async function checkPrivate(){
 const res=await fetch('https://api.github.com/repos/'+REPO,{
  headers:authHeaders(token),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)
 });
 if(!res.ok)throw Error('无法核实私有仓库。请检查所有者和令牌权限。');
 const info=await res.json();
 if(info.private!==true||info.full_name?.toLowerCase()!==REPO.toLowerCase())
    throw Error('目标不是指定的私有仓库，禁止上传。');
}
