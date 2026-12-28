'use strict';
// Global adapter for shared globe renderer. Real mode has no sample fallback.
let year=0;
window.AnnualRealFootprint=null;
const el=id=>document.getElementById(id);
function modal(title,body){el('detailTitle').textContent=title;el('detailBody').innerHTML=body;if(!el('detail').open)el('detail').showModal();}
el('close').addEventListener('click',()=>el('detail').close());
window.setAnnualRealFootprint=(y,f)=>{year=Number(y);window.AnnualRealFootprint=f||null;};
