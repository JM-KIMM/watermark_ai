export async function reviewRedactions(numbers, total, terms, mark, bounds, render) {
  const dialog=document.querySelector('#review'), scroll=dialog.querySelector('#reviewScroll');
  const select=dialog.querySelector('#maskTerm'),mode=dialog.querySelector('#drawMode');
  const count=dialog.querySelector('#reviewCount'), seen=new Set(), masks=new Map();
  const controller=new AbortController();
  const on=(target,event,fn)=>target.addEventListener(event,fn,{signal:controller.signal});
  dialog.querySelector('#reviewMark').textContent='네 방향 워터마크 · '+mark;
  select.replaceChildren(...terms.map(term=>new Option(term,term)));
  mode.checked=false; scroll.classList.remove('edit');
  on(mode,'change',()=>scroll.classList.toggle('edit',mode.checked));
  const sheets=new Map();
  let failure;
  function update() {
    count.value='화면 표시 '+seen.size+' / 선택 '+numbers.length+'쪽';
    dialog.querySelector('[value="confirm"]').disabled=!seen.size;
  }
  function paint(s,pending) {
    if(!s.base) return;
    const ctx=s.canvas.getContext('2d');
    ctx.drawImage(s.base,0,0);
    ctx.fillStyle='black';
    for(const {rect:[x,y,r,b]} of [...s.marks,...(pending?[{rect:pending}]:[])])
      ctx.fillRect(x,y,r-x,b-y);
    s.undo.disabled=!s.marks.length;
  }
  function placeholder(s) {
    s.canvas.width=24;s.canvas.height=Math.max(1,Math.round(24*s.ratio));
    if(s.base) s.base.width=s.base.height=1;
    s.base=null;
    s.full.disabled=s.undo.disabled=true;
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries) {
      const s=sheets.get(entry.target);
      const token=++s.token;
      if(!entry.isIntersecting){s.start=null;placeholder(s);continue;}
      if(s.base) continue;
      render(s.n).then(({canvas,margin})=>{
        if(controller.signal.aborted || s.token!==token){canvas.width=canvas.height=1;return;}
        s.base=canvas;s.margin=margin;
        s.canvas.width=canvas.width;s.canvas.height=canvas.height;
        s.full.disabled=false;paint(s);seen.add(s.n);update();
      }).catch(error=>{if(!controller.signal.aborted){failure=error;dialog.close('error');}});
    }
  },{root:scroll});
  for(const n of numbers) {
    const article=document.createElement('article'),bar=document.createElement('div');
    const canvas=document.createElement('canvas'),title=document.createElement('strong');
    const undo=document.createElement('button'),full=document.createElement('button');
    article.dataset.page=n;bar.className='sheetBar';title.textContent=n+' / '+total+'쪽';
    undo.textContent='가림 되돌리기';full.textContent='이 쪽 전체 가리기';
    undo.disabled=true;undo.type=full.type='button';
    canvas.setAttribute('aria-label',n+'쪽 워터마크와 가림 미리보기');
    bar.append(title,undo,full);article.append(bar,canvas);scroll.append(article);
    const [width,height]=bounds(n);
    const s={n,canvas,undo,full,marks:[],ratio:height/width,token:0,base:null,start:null};
    sheets.set(canvas,s);masks.set(n,s.marks);placeholder(s);observer.observe(canvas);
    function position(e) {
      const r=canvas.getBoundingClientRect(), m=s.margin;
      return [Math.max(m,Math.min(canvas.width-m,(e.clientX-r.left)*canvas.width/r.width)),
              Math.max(m,Math.min(canvas.height-m,(e.clientY-r.top)*canvas.height/r.height))];
    }
    function rectangle(a,b) {return [Math.floor(Math.min(a[0],b[0])),Math.floor(Math.min(a[1],b[1])),Math.ceil(Math.max(a[0],b[0])),Math.ceil(Math.max(a[1],b[1]))];}
    on(canvas,'pointerdown',e=>{
      if(!s.base || !mode.checked || !e.isPrimary || e.button!==0)return;
      s.start=position(e);canvas.setPointerCapture(e.pointerId);
    });
    on(canvas,'pointermove',e=>{if(s.start && e.isPrimary) paint(s,rectangle(s.start,position(e)));});
    on(canvas,'pointercancel',()=>{s.start=null;paint(s);});
    on(canvas,'pointerup',e=>{
      if(!s.start || !e.isPrimary)return;
      const rect=rectangle(s.start,position(e));s.start=null;
      if(rect[2]-rect[0]>=2 && rect[3]-rect[1]>=2)s.marks.push({term:select.value,rect});
      paint(s);
    });
    on(undo,'click',()=>{s.marks.pop();paint(s);});
    on(full,'click',()=>{
      if(!s.base)return;
      const m=s.margin;
      s.marks.push({term:select.value,rect:[m,m,canvas.width-m,canvas.height-m]});paint(s);
    });
  }
  update();dialog.returnValue='';
  const closed=new Promise(resolve=>on(dialog,'close',resolve));
  dialog.showModal();scroll.scrollTop=0;
  try {
    await closed;
    if(failure) throw failure;
    if(dialog.returnValue!=='confirm') throw new Error('검수를 취소했습니다.');
    return {masks,seen};
  } finally {
    controller.abort();observer.disconnect();
    for(const s of sheets.values())placeholder(s);
    scroll.replaceChildren();select.replaceChildren();
  }
}
