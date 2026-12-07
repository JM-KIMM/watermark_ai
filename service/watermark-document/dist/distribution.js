const field = id => document.getElementById(id);
const rules = [
  ['식별번호','생년월일과 식별번호 형식이 이어집니다.',true,/(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[- \t]?[1-8]\d{6}(?!\d)/g],
  ['계좌번호','계좌 항목 옆에 금융번호가 있습니다.',true,/(?:계좌번호|입금계좌)[ \t]*[:：]?[ \t]*(?:[가-힣]{2,8}은행[ \t]*)?(\d{2,6}(?:[- ]\d{1,8}){1,4}|\d{10,16})/g],
  ['건강 정보','진단명 또는 질병명 항목에 값이 기재됐습니다.',true,/(?:진단명|질병명)[ \t]*[:：][ \t]*([^\n\r|;]{1,45})/g],
  ['휴대전화','개인에게 직접 연락할 수 있는 번호 형식입니다.',false,/(?<!\d)01[016789][ \t.-]?\d{3,4}[ \t.-]?\d{4}(?!\d)/g],
  ['이메일','공용·개인 주소인지 수신처와 용도를 확인하세요.',false,/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
  ['성명','이름 항목에 한글 성명이 기재됐습니다.',false,/(?:성명|이름|신청인)[ \t]*[:：][ \t]*([가-힣]{2,5})(?![가-힣])/g],
  ['주소','주소 항목에 기재된 위치 정보입니다.',false,/(?:거주지|자택주소|주소)[ \t]*[:：][ \t]*([^\n\r|;]{4,65})/g],
  ['예산·입찰 금액','예정가격·미공개 예산 항목의 금액입니다. 공개 시점을 확인하세요.',false,/(?:예정가격|미공개[ \t]*예산|입찰예정가)[ \t]*[:：]?[ \t]*([₩￦]?[ \t]*\d[\d,.]*(?:[ \t]*(?:억|만|천))?[ \t]*원)/g],
];

export function ranges(numbers) {
  const result=[];
  for(const n of [...new Set(numbers)].sort((a,b)=>a-b)) {
    const last=result[result.length-1];
    if(last && n===last[1]+1) last[1]=n;
    else result.push([n,n]);
  }
  return result.map(([a,b])=>a===b?String(a):a+'-'+b).join(', ');
}
export function parsePages(value,total) {
  const pages=new Set();
  if(!value.trim()) return pages;
  for(const part of value.split(',')) {
    const match=/^\s*(\d+)(?:\s*[-~]\s*(\d+))?\s*$/.exec(part);
    const a=Number(match?.[1]), b=Number(match?.[2]??a);
    if(!match || a<1 || b<a || b>total) throw new Error('검토할 쪽을 1~'+total+' 범위에서 입력하세요. 예: 2, 5-8');
    for(let i=a;i<=b;i++) pages.add(i);
  }
  return pages;
}
export async function inspectCandidates(doc,active,progress) {
  const found=new Map(),images=[];
  for(let i=0;i<doc.countPages();i++) {
    if(!active()) return null;
    if(i%4===0) {
      progress.textContent=(i+1)+' / '+doc.countPages()+'쪽 검사 중…';
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    const page=doc.loadPage(i);
    try {
      const text=page.toStructuredText('preserve-images');
      try {
        const content=text.asText();
        let imagePresent=false;
        text.walk({onImageBlock(bounds,matrix,image){imagePresent=true;image.destroy();}});
        if(imagePresent || !content.trim()) images.push(i+1);
        for(const [type,reason,priority,pattern] of rules) {
          for(const match of content.matchAll(pattern)) {
            const value=(match[1]??match[0]).trim();
            if(!value) continue;
            if(!found.has(value)) found.set(value,{value,type,reason,priority,pages:new Set(),hits:0});
            const item=found.get(value);item.pages.add(i+1);item.hits++;
          }
        }
      } finally {text.destroy();}
    } finally {page.destroy();}
  }
  return {items:[...found.values()].sort((a,b)=>Number(b.priority)-Number(a.priority)),images,count:doc.countPages()};
}
export function displayCandidates(report) {
  const list=field('candidateList');list.replaceChildren();
  for(const item of report.items) {
    const row=document.createElement('label'), box=document.createElement('input');
    box.type='checkbox';box.checked=item.priority;box.value=item.value;
    const title=document.createElement('strong');
    title.textContent=(item.priority?'우선 가림 · ':'검토 권장 · ')+item.type+' · '+item.value;
    const detail=document.createElement('small');
    detail.textContent=item.reason+' '+ranges(item.pages)+'쪽 · '+item.hits+'회';
    row.append(box,title,detail);list.append(row);
  }
  field('candidateSummary').textContent=report.count+'쪽 검사 · 가림 후보 '+report.items.length+'개 · 우선 가림 '+report.items.filter(x=>x.priority).length+'개';
  field('imageSummary').textContent=report.images.length?'이미지 또는 추출 가능한 글자가 없는 쪽: '+ranges(report.images)+' ('+report.images.length+'쪽). 이 영역은 글자 형식 검색에서 빠질 수 있습니다.':'이미지 또는 글자가 없는 페이지가 발견되지 않았습니다.';
  field('imagePages').disabled=!report.images.length;
  field('hitPages').disabled=!report.items.length;
}

export function verifyGenerated(mu,bytes,key,pages) {
  const doc=mu.Document.openDocument(bytes,'application/pdf');
  try {
    if(!doc.needsPassword() || !doc.authenticatePassword(key) || doc.countPages()!==pages)
      throw new Error('열람 암호 또는 페이지 수 검증에 실패했습니다.');
    for(let i=0;i<pages;i++) {
      const page=doc.loadPage(i);
      try {
        const text=page.toStructuredText();
        try { if (/[^\s\uE000-\uF8FF]/u.test(text.asText())) throw new Error((i+1)+'쪽에 일반 문자 코드가 남았습니다.'); }
        finally { text.destroy(); }
      } finally {page.destroy();}
    }
  } finally {doc.destroy();}
}
export async function sha256(bytes) {
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
export function installComparison() {
  const form=field('compare'), message=field('comparison');
  let revision=0;
  form.addEventListener('input',()=>{revision++;message.textContent='';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const version=++revision;
    try {
      const recordFile=field('storedReceipt').files[0],pdfFile=field('storedPdf').files[0];
      if(recordFile.size>4000000) throw new Error();
      const record=JSON.parse(await recordFile.text());
      if(record.format!=='watermark-ai/issuance-v1' || !/^[a-f0-9]{64}$/.test(record.sha256)) throw new Error();
      const matches=record.sha256===await sha256(await pdfFile.arrayBuffer());
      if(version===revision) message.textContent=matches?'일치합니다. 보관한 발급기록과 같은 PDF 파일입니다.':'불일치합니다. 파일이 바뀌었거나 다른 사본의 기록입니다.';
    } catch { if(version===revision) message.textContent='발급기록 JSON과 PDF를 확인하세요.'; }
  });
}
