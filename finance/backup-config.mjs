import {authHeaders} from './sync-transport.mjs';

// Keep the unmasked destination out of browser storage and sync envelopes.
export function backupLabel(path) {
 if(typeof path!=='string'||path.length>512||!/^[a-z]:\\[^\\]/i.test(path)||
    /[\x00-\x1f<>:"/|?*]/.test(path.slice(2))||path.split('\\').includes('..'))
   throw Error('私仓备份目录无效');
 return path.replace(/\d{4,}/g,'••••');
}

export async function readBackupLabel(repo,token,request=fetch) {
 const base='https://api.github.com/repos/'+repo;
 const headers=authHeaders(token);
 const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)};
 const response=await request(base,{...options,headers});
 if(!response.ok)throw Error('无法核验仓库');
 const info=await response.json();
 if(info.private!==true||info.full_name?.toLowerCase()!==repo.toLowerCase())throw Error('备份目录必须来自指定私仓');
 const data=await request(base+'/contents/config/backup.json?ref=main',{
   ...options,headers:{...headers,Accept:'application/vnd.github.raw+json'}
 });
 if(!data.ok)throw Error('无法读取私仓备份目录');
 const config=await data.json();
 if(config?.schema!==1)throw Error('备份配置版本无效');
 return backupLabel(config.nasPath);
}
