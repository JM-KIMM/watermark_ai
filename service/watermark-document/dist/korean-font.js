// Type 3 character procedures paint the visible glyphs. Neither glyph names nor
// ToUnicode entries contain the source Unicode values.
export function glyphBoxes(page, scale, dx, dy, canvas, redactions) {
  const boxes = [];
  const text = page.toStructuredText();
  try {
    text.walk({onChar(ch, origin, font, size, q) {
      font.destroy();
      if (!ch.trim()) return;
      const xs = [q[0],q[2],q[4],q[6]], ys = [q[1],q[3],q[5],q[7]];
      const x = Math.max(0,Math.floor(Math.min(...xs)*scale)+dx);
      const y = Math.max(0,Math.floor(Math.min(...ys)*scale)+dy);
      const right = Math.min(canvas.width,Math.ceil(Math.max(...xs)*scale)+dx);
      const bottom = Math.min(canvas.height,Math.ceil(Math.max(...ys)*scale)+dy);
      if (right<=x || bottom<=y) return;
      if (redactions.some(([l,t,r,b]) => x<r && right>l && y<b && bottom>t)) return;
      boxes.push({x,y,w:right-x,h:bottom-y});
    }});
  } finally { text.destroy(); }
  return boxes;
}
const byte = n => n.toString(16).padStart(2,'0');
const number = n => Number(n.toFixed(5));
function shuffled(length) {
  const order = Array.from({length},(_,i)=>i);
  const r = crypto.getRandomValues(new Uint32Array(length));
  for (let i=length-1;i>0;i--) {
    const j=r[i]%(i+1);
    [order[i],order[j]]=[order[j],order[i]];
  }
  return order;
}
export async function mappedFonts(mu,doc,canvas,boxes,pw,ph,owned) {
  const fonts={}, commands=[];
  // Each bank is a compact bitmap atlas. It contains only already-redacted pixels.
  for(let start=0;start<boxes.length;) {
    let aw=0,ah=0;
    const bank=[];
    while(start<boxes.length && bank.length<96) {
      const b=boxes[start], nextW=aw+b.w+2, nextH=Math.max(ah,b.h+2);
      if(bank.length && (nextW>8192 || nextW*nextH>12000000)) break;
      bank.push({...b,offset:aw+1});
      aw=nextW;ah=nextH;start++;
    }
    const atlas=document.createElement('canvas');
    atlas.width=aw;atlas.height=ah;
    const ctx=atlas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,aw,ah);
    for(const b of bank) ctx.drawImage(canvas,b.x,b.y,b.w,b.h,b.offset,1,b.w,b.h);
    const blob=await new Promise(resolve=>atlas.toBlob(resolve,'image/png'));
    atlas.width=atlas.height=1;
    const image=new mu.Image(new Uint8Array(await blob.arrayBuffer()));
    const ref=doc.addImage(image);image.destroy();
    const procs={},names=[],mappings=[], order=shuffled(bank.length);
    const tags=crypto.getRandomValues(new Uint16Array(bank.length));
    const fname='K'+Object.keys(fonts).length;
    for(let k=0;k<bank.length;k++) {
      const b=bank[order[k]], code=k+1,name='g'+code;
      const stream='1 0 d0 q 0 0 1 1 re W n '+[aw/b.w,0,0,ah/b.h,-b.offset/b.w,-(ah-1-b.h)/b.h].map(number).join(' ')+' cm /A Do Q';
      procs[name]=doc.addStream(stream,{});
      names.push(name);
      mappings.push('<'+byte(code)+'> <'+(0xe000+tags[k]%6400).toString(16)+'>');
      b.code=code;
    }
    const cmap=doc.addStream('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Local) /Ordering (K) /Supplement 0 >> def /CMapName /K def /CMapType 2 def 1 begincodespacerange <00> <ff> endcodespacerange '+bank.length+' beginbfchar\n'+mappings.join('\n')+'\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end',{});
    const font=doc.addObject({Type:'Font',Subtype:'Type3',FontBBox:[0,0,1,1],FontMatrix:[1,0,0,1,0,0],CharProcs:procs,Encoding:{Type:'Encoding',Differences:[1,...names]},FirstChar:1,LastChar:bank.length,Widths:bank.map(()=>1),Resources:{XObject:{A:ref}},ToUnicode:cmap});
    for(const obj of [ref,cmap,...Object.values(procs)]) obj.destroy();
    fonts[fname]=font;owned.push(font);
    commands.push('BT /'+fname+' 1 Tf');
    for(const b of bank) {
      const matrix=[b.w*pw/canvas.width,0,0,b.h*ph/canvas.height,b.x*pw/canvas.width,(canvas.height-b.y-b.h)*ph/canvas.height];
      commands.push(matrix.map(number).join(' ')+' Tm <'+byte(b.code)+'> Tj');
    }
    commands.push('ET');
  }
  // Remove those pixels from the background only after all overlapping tiles
  // have been sampled. The letters are now drawn by the font itself.
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';
  for(const b of boxes) ctx.fillRect(b.x,b.y,b.w,b.h);
  return {fonts,commands};
}
