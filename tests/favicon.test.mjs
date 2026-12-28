import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ledgers={finance:'icon.svg',life:'icon.svg',time:'timeledger.svg',learn:'icon.svg',weekly:'icon.svg'};
test('each secondary ledger has independently versioned SVG and 192/256px PNG favicons',()=>{
 const icons=new Set();for(const [ledger,svg] of Object.entries(ledgers)){
  const html=readFileSync(new URL('../'+ledger+'/index.html',import.meta.url),'utf8');
  assert.ok(html.includes(`sizes="any" href="./${svg}?v=brand-20261228-hd"`));
  assert.ok(readFileSync(new URL('../'+ledger+'/'+svg,import.meta.url),'utf8').includes('<svg'));
  for(const size of [192,256]){
   const re=new RegExp(`sizes="${size}x${size}" href="data:image/png;base64,([A-Za-z0-9+/=]+)"`),m=html.match(re);assert.ok(m,ledger);
   let b=Buffer.from(m[1],'base64');assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(b.readUInt32BE(16),size);assert.equal(b.readUInt32BE(20),size);assert.ok(!icons.has(m[1]));icons.add(m[1]);
  }
  if(ledger==='life'||ledger==='weekly')assert.match(html,/img-src 'self'[^;]*data:;/);
 }
 assert.equal(icons.size,10);
 const root=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(root,/href="\.\/ledger\.svg"/);
});
