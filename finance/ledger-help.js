// Shared overlay for the inline circled question-mark controls.
if(typeof document!=='undefined'){
  const dialog=document.getElementById('labHelpDialog');
  if(dialog){
    const heading=document.getElementById('labHelpHeading'), body=document.getElementById('labHelpBody');
    const close=document.getElementById('labHelpClose');
    let opener=null;
    document.addEventListener('click',event=>{
      const button=event.target.closest?.('button[data-lab-help]');
      if(!button||dialog.open)return;
      const source=document.getElementById(button.dataset.labHelp);
      if(!source)return;
      const copy=source.cloneNode(true);
      copy.removeAttribute('id');
      copy.removeAttribute('hidden');
      copy.classList.remove('lab-help-source');
      for(const node of copy.querySelectorAll('[id]'))node.removeAttribute('id');
      heading.textContent=button.dataset.labHelpTitle||button.getAttribute('aria-label')||'说明';
      body.replaceChildren(copy);
      opener=button;
      dialog.showModal();
      body.scrollTop=0;
    });
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{
      body.replaceChildren();
      if(opener?.isConnected)opener.focus({preventScroll:true});
      opener=null;
    });
  }
}
