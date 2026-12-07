import {glyphBoxes,mappedFonts} from './korean-font.js';
import {reviewRedactions} from './redaction-review.js';
import {inspectCandidates, displayCandidates, ranges, parsePages, verifyGenerated, sha256, installComparison} from './distribution.js';
const el = id => document.getElementById(id);
const hex = bytes => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
let downloadUrl;
let receiptUrl;
installComparison();
function clearResult() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  if (receiptUrl) URL.revokeObjectURL(receiptUrl);
  receiptUrl=null;
  el('receipt').removeAttribute('href');
  downloadUrl = null;
  el('download').removeAttribute('href');
  el('result').hidden = true;
  el('key').value = '';
  el('status').textContent = '';
}
el('issue').addEventListener('input', clearResult);
let revision=0, report=null;
async function refreshSuggestions() {
  const version=++revision, file=el('pdf').files[0];
  const current=()=>version===revision;
  report=null;
  el('issueButton').disabled=true;
  el('candidateList').replaceChildren();
  el('imageSummary').textContent='';
  el('pageRange').value='';
  el('hitPages').disabled=el('imagePages').disabled=true;
  el('candidateSummary').textContent=file?'문서를 여는 중…':'PDF를 선택하세요.';
  if(!file) return;
  let doc;
  try {
    const mu=await import('./vendor/mupdf/mupdf.js');
    doc=mu.Document.openDocument(await file.arrayBuffer(),'application/pdf');
    if(!current()) return;
    if(doc.needsPassword() && !doc.authenticatePassword(el('original').value)) throw new Error('원본 열람 암호를 입력하세요.');
    if(!doc.isPDF() || !doc.countPages()) throw new Error('페이지가 있는 PDF를 선택하세요.');
    const result=await inspectCandidates(doc,current,el('candidateSummary'));
    if(!current()) return;
    report=result;
    displayCandidates(report);
    el('issueButton').disabled=false;
  } catch(error) {
    if(current()) el('candidateSummary').textContent='검사 대기 · '+error.message;
  } finally {doc?.destroy();}
}
el('pdf').addEventListener('change',refreshSuggestions);
el('original').addEventListener('input',refreshSuggestions);
const choices=()=>new Set([...el('candidateList').querySelectorAll(':checked')].map(box=>box.value));
function addReviewPages(newPages) {
  try {
    el('pageRange').value=ranges([...parsePages(el('pageRange').value,report.count),...newPages]);
    clearResult();
  } catch(error) {el('status').textContent=error.message;}
}
el('imagePages').addEventListener('click',()=>addReviewPages(report.images));
el('hitPages').addEventListener('click',()=>{
  const selected=choices();
  addReviewPages(report.items.filter(item=>selected.has(item.value)).flatMap(item=>[...item.pages]));
});
function drawEdge(ctx, x, y, length, angle, mark, margin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.rect(margin, 0, length - 2 * margin, margin);
  ctx.clip();
  ctx.fillStyle = '#445350';
  ctx.textBaseline = 'middle';
  const available = length - 2 * margin;
  const step = ctx.measureText(mark).width + margin;
  for (let pos = margin; pos < length - margin; pos += step)
    ctx.fillText(mark, pos, margin / 2, available);
  ctx.restore();
}
function coverMatches(ctx, page, counts, scale, dx, dy) {
  const rectangles=[];
  let matches=0;
  ctx.fillStyle = 'black';
  for (const [term, count] of counts) {
    const hits = page.search(term);
    const quads = hits.flat();
    if (quads.length >= 500) throw new Error('한 페이지의 검색 결과가 너무 많습니다. 원본에서 문구를 가려 주세요.');
    for (const [x1,y1,x2,y2,x3,y3,x4,y4] of quads) {
      const left = Math.floor(scale*Math.min(x1,x2,x3,x4))+dx-2;
      const top = Math.floor(scale*Math.min(y1,y2,y3,y4))+dy-2;
      const right = Math.ceil(scale*Math.max(x1,x2,x3,x4))+dx+2;
      const bottom = Math.ceil(scale*Math.max(y1,y2,y3,y4))+dy+2;
      ctx.fillRect(left,top,right-left,bottom-top); rectangles.push([left,top,right,bottom]);
    }
    matches+=hits.length;
    counts.set(term,count + hits.length);
  }
  return {rectangles,matches};
}
async function addMarkedPage(mu, input, output, index, label, counts, masks=[], reviewed=false) {
  const page = input.loadPage(index);
  const owned = [page];
  const canvas = document.createElement('canvas');
  let transferred=false;
  try {
    const [x0,y0,x1,y1] = page.getBounds();
    const width = x1-x0, height = y1-y0;
    if (!(width > 0 && height > 0)) throw new Error('페이지 크기를 확인하세요.');
    const scale = Math.min(2.5, Math.sqrt(12000000 / ((width+32)*(height+32))), 12000/Math.max(width+32,height+32));
    const pixels = page.toPixmap(mu.Matrix.scale(scale,scale),mu.ColorSpace.DeviceRGB,false,true);
    owned.push(pixels);
    const bitmap = await createImageBitmap(new Blob([pixels.asPNG()],{type:'image/png'}));
    const margin = Math.max(1,Math.round(16*scale));
    canvas.width = bitmap.width + 2*margin;
    canvas.height = bitmap.height + 2*margin;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,margin,margin);
    bitmap.close();
    const {rectangles:covered,matches} = coverMatches(ctx,page,counts,scale,margin-pixels.getX(),margin-pixels.getY());
    if (masks.length) {
      ctx.fillStyle = 'black';
      for (const {rect,term} of masks) {
        const [left,top,right,bottom] = rect;
        ctx.fillRect(left,top,right-left,bottom-top);
        covered.push(rect);
        if(counts.has(term)) counts.set(term,counts.get(term)+1);
      }
    }
    ctx.font = Math.max(1,7*scale)+'px "Malgun Gothic",sans-serif';
    const w=canvas.width, h=canvas.height;
    drawEdge(ctx,0,0,w,0,label,margin);
    drawEdge(ctx,w,0,h,Math.PI/2,label,margin);
    drawEdge(ctx,w,h,w,Math.PI,label,margin);
    drawEdge(ctx,0,h,h,-Math.PI/2,label,margin);
    if(!output) {
      transferred=true;
      return {canvas,margin};
    }
    const pw=width+32, ph=height+32;
    const boxes=glyphBoxes(page,scale,margin-pixels.getX(),margin-pixels.getY(),canvas,covered);
    const {fonts,commands}=await mappedFonts(mu,output,canvas,boxes,pw,ph,owned);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
    const image = new mu.Image(new Uint8Array(await blob.arrayBuffer()));
    owned.push(image);
    const ref = output.addImage(image);
    owned.push(ref);
    const object = output.addPage([0,0,pw,ph],0,{XObject:{Im:ref},Font:fonts},'q '+pw+' 0 0 '+ph+' 0 0 cm /Im Do Q\n'+commands.join('\n'));
    owned.push(object);
    output.insertPage(-1,object);
    return {page:index+1,remapped:boxes.length>0,reviewed,automatic:matches,manual:masks.length};
  } finally {
    if(!transferred) canvas.width = canvas.height = 1;
    for (const obj of owned.reverse()) obj.destroy();
  }
}
el('issue').addEventListener('submit', async event => {
  event.preventDefault();
  clearResult();
  if(!report) return;
  const recipient = el('recipient').value.trim();
  if (!recipient) { el('status').textContent = '수신처를 입력하세요.'; return; }
  el('fields').disabled = true;
  const owned=[];
  try {
    el('status').textContent = 'PDF 엔진을 준비하고 있습니다…';
    const mu = await import('./vendor/mupdf/mupdf.js');
    const input = mu.Document.openDocument(await el('pdf').files[0].arrayBuffer(),'application/pdf');
    owned.push(input);
    if (input.needsPassword() && !input.authenticatePassword(el('original').value))
      throw new Error('원본 PDF의 열람 암호를 확인하세요.');
    if (!input.isPDF() || !input.countPages()) throw new Error('페이지가 있는 PDF를 선택하세요.');
    const output = new mu.PDFDocument();
    owned.push(output);
    const serial = hex(8).toUpperCase();
    const terms = el('redactions').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const toReview=parsePages(el('pageRange').value,report.count);
    terms.push(...choices());
    const counts = new Map(terms.map(term => [term,0]));
    const kind=el('kind').value, pages=[];
    const count = input.countPages();
    const selected=el('visual').checked?Array.from({length:count},(_,i)=>i+1):[...toReview].sort((a,b)=>a-b);
    const mark=kind+' · '+recipient+' · '+serial;
    const label=n=>mark+' · '+n+'/'+count;
    const dimensions=n=>{
      const page=input.loadPage(n-1);
      try {const [x,y,r,b]=page.getBounds();return [r-x+32,b-y+32];}
      finally {page.destroy();}
    };
    const review=selected.length ? await reviewRedactions(selected,count,counts.size?[...counts.keys()]:['직접 지정'],mark,dimensions,
      n=>addMarkedPage(mu,input,null,n-1,label(n),new Map(counts))) : {masks:new Map(),seen:new Set()};
    let mappedPages=0;
    for (let i=0;i<count;i++) {
      el('status').textContent = (i+1)+' / '+count+' 페이지 보호 중…';
      await new Promise(resolve => setTimeout(resolve,0));
      const info=await addMarkedPage(mu,input,output,i,label(i+1),counts,review.masks.get(i+1),review.seen.has(i+1));
      pages.push(info);
      if(info.remapped) mappedPages++;
    }
    if ([...counts.values()].includes(0)) throw new Error('찾지 못한 문구가 있습니다. 원본의 띄어쓰기와 스캔 여부를 확인하세요.');
    const key = hex(16);
    const bytes = output.saveToBuffer('compress=yes,garbage=4,encrypt=aes-256,user-password='+key+',owner-password='+hex(24)+',permissions=0');
    owned.push(bytes);
    const payload=bytes.asUint8Array().slice();
    verifyGenerated(mu,payload,key,count);
    const record={format:'watermark-ai/issuance-v1',serial,recipient,kind,issuedAt:new Date().toISOString(),sha256:await sha256(payload),candidateScan:true,imageOrUnsearchablePages:report.images,pages};
    receiptUrl=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
    el('receipt').href=receiptUrl;
    el('receipt').download='발급기록-'+serial+'.json';
    downloadUrl = URL.createObjectURL(new Blob([payload],{type:'application/pdf'}));
    el('download').href = downloadUrl;
    el('download').download = '배포본-'+serial+'.pdf';
    el('key').value = key;
    el('serial').textContent = recipient+' · 배포번호 '+serial+' · '+count+'쪽 · 문자 재매핑 '+mappedPages+'쪽 · 이미지 전용 '+(count-mappedPages)+'쪽';
    const masks=pages.reduce((sum,p)=>sum+p.automatic+p.manual,0);
    if(masks) el('serial').textContent += ' · 가림 '+masks+'곳';
    el('checked').textContent='최종 PDF 재검사 완료 · 열람 암호, 페이지 수, 텍스트 추출 검사 통과';
    el('checked').textContent+=' · 검수 화면에 표시 '+pages.filter(p=>p.reviewed).length+' / '+count+'쪽';
    el('result').hidden = false;
    el('status').textContent = '발급 완료. 아래에서 열람 암호를 복사하고 파일을 내려받으세요.';
  } catch (error) {
    el('status').textContent = '발급 실패. '+error.message;
  } finally {
    for (const obj of owned.reverse()) obj.destroy();
    el('fields').disabled = false;
  }
});
