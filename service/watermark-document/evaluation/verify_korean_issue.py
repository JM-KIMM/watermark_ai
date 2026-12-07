"""Exercise the shipping UI with a public Hancom PDF and controlled redaction cases.
Usage: python verify_korean_issue.py PUBLIC_PDF EMPTY_OUTPUT_DIR [SERVICE_URL]
"""
import functools
import http.server
import json
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pymupdf as pdf
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
TERM = "미공개예산"
FONT = "C:/Windows/Fonts/malgun.ttf"


def line(page, x, y, value):
    page.insert_text((x, y), value, fontname="Malgun", fontfile=FONT, fontsize=17)


def fixtures(out):
    with pdf.open() as doc:
        for angle in (0, 90, 180, 270):
            page = doc.new_page(width=460, height=290)
            line(page, 32, 48, "예산 검토 결과 2026")
            for y in (66, 114, 162):
                page.draw_line((22,y),(400,y))
            for x in (22,195,400):
                page.draw_line((x,66),(x,162))
            for y in (99,148):
                line(page, 32, y, TERM)
                line(page, 209, y, "12,345,000원")
            page.draw_circle((126,94),21,color=(.8,0,0),width=2)
            page.set_rotation(angle)
        doc.embfile_add("internal-note.txt",b"Confidential fixture attachment")
        doc.set_metadata({"title":"Internal fixture title"})
        doc.save(out/"table.pdf")
        pix = doc[0].get_pixmap(matrix=pdf.Matrix(2,2))
        with pdf.open() as mixed:
            mixed.insert_pdf(doc,from_page=0,to_page=0)
            page=mixed.new_page(width=460,height=290)
            page.insert_image(page.rect,pixmap=pix)
            page=mixed.new_page(width=460,height=350)
            line(page,25,34,"첨부 검토 자료")
            page.insert_image(pdf.Rect(0,50,460,340),pixmap=pix)
            mixed.save(out/"mixed.pdf")


def issue(ui,source,out,term="",reject=False):
    ui.locator("#pdf").set_input_files(source)
    ui.locator("#recipient").fill("검증팀")
    ui.locator("#redactions").fill(term)
    start=time.monotonic()
    ui.locator("#visual").set_checked(bool(term))
    ui.locator("#issueButton").click()
    if term:
        expect(ui.locator("#review")).to_be_visible()
        ui.locator("#drawMode").check()
        expect(ui.locator("#reviewMark")).to_contain_text("검증팀")
        with pdf.open(source) as src:
            for i,page in enumerate(src):
                sheet=ui.locator(f'#review article[data-page="{i+1}"]')
                canvas=sheet.locator("canvas")
                canvas.scroll_into_view_if_needed()
                expect(sheet.get_by_text("이 쪽 전체 가리기")).to_be_enabled()
                if source.name=="mixed.pdf" and i>0:
                    canvas.evaluate("c => c.scrollIntoView({block: 'center'})")
                    box=canvas.bounding_box()
                    for y in (99,148):
                        offset=50 if i==2 else 0
                        def screen(x,yp):
                            return (box["x"]+(x+16)*box["width"]/(page.rect.width+32),
                                    box["y"]+(yp+offset+16)*box["height"]/(page.rect.height+32))
                        ui.mouse.move(*screen(27,y-20))
                        ui.mouse.down()
                        ui.mouse.move(*screen(122,y+5))
                        ui.mouse.up()
                    expect(sheet.get_by_text("가림 되돌리기")).to_be_enabled()
        ui.locator('#review [value="confirm"]').click()
    expect(ui.locator("#status")).to_contain_text("발급 실패" if reject else "발급 완료",timeout=240000)
    status=ui.locator("#status").inner_text()
    if reject:
        assert not ui.locator("#result").is_visible(),status
        return {"status":status}
    assert ui.locator("#result").is_visible(),status
    with ui.expect_download() as dl:
        ui.locator("#download").click()
    dl.value.save_as(out)
    return ui.locator("#key").input_value(),round(time.monotonic()-start,2),ui.locator("#serial").inner_text()


def inspect(source,output,key,masked=False):
    scores=[]
    with pdf.open(source) as src,pdf.open(output) as dst:
        assert dst.needs_pass and not dst.authenticate("wrong") and dst.authenticate(key)
        assert len(src)==len(dst) and not dst.embfile_count()
        assert dst.metadata.get("title")!="Internal fixture title"
        for a,b in zip(src,dst):
            for margin in (pdf.Rect(16,0,b.rect.width-16,16),
                           pdf.Rect(16,b.rect.height-16,b.rect.width-16,b.rect.height),
                           pdf.Rect(0,16,16,b.rect.height-16),
                           pdf.Rect(b.rect.width-16,16,b.rect.width,b.rect.height-16)):
                assert min(b.get_pixmap(clip=margin,colorspace=pdf.csGRAY).samples)<190
            chars="".join(b.get_text().split())
            assert all(0xe000<=ord(c)<=0xf8ff for c in chars)
            if a.get_text().strip():
                assert chars
            p=a.get_pixmap(colorspace=pdf.csRGB)
            q=b.get_pixmap(colorspace=pdf.csRGB,clip=b.rect+(16,16,-16,-16))
            assert (p.width,p.height)==(q.width,q.height)
            diff=np.abs(np.frombuffer(p.samples,np.uint8).astype(np.int16)-np.frombuffer(q.samples,np.uint8))
            regions=a.search_for(TERM) if masked else []
            if source.name=="mixed.pdf" and a.number>0:
                offset=50 if a.number==2 else 0
                regions=[pdf.Rect(31,y+offset-16,112,y+offset+1) for y in (99,148)]
            for rect in regions:
                patch=b.get_pixmap(clip=(rect*a.rotation_matrix)+(16,16,16,16))
                assert max(patch.samples)<10
            scores.append({"page":a.number+1,"private_codes":len(chars),"mean_rgb_error_0_255":round(float(diff.mean()),3),"black_regions_checked":len(regions)})
    return scores


def main():
    public=Path(sys.argv[1]).resolve()
    out=Path(sys.argv[2]).resolve()
    out.mkdir(exist_ok=False)
    fixtures(out)
    handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT/"service/dist"))
    server=http.server.ThreadingHTTPServer(("127.0.0.1",0),handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    result={}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge")
        ui=browser.new_page()
        ui.goto(sys.argv[3] if len(sys.argv)>3 else f"http://127.0.0.1:{server.server_port}")
        for name,source,term in [("public",public,""),("table",out/"table.pdf",""),("masked",out/"table.pdf",TERM),("mixed",out/"mixed.pdf",TERM)]:
            output=out/(name+"-issued.pdf")
            key,seconds,status=issue(ui,source,output,term)
            result[name]={"seconds":seconds,"bytes":output.stat().st_size,"status":status,"pages":inspect(source,output,key,bool(term))}
            with pdf.open(output) as d:
                d.authenticate(key)
                for i,page in enumerate(d):
                    if i==0 or name=="mixed":
                        page.get_pixmap(matrix=pdf.Matrix(2,2)).save(out/f"{name}-{i+1}.png")
        result["absent"]=issue(ui,out/"table.pdf",None,"가나다라마바사없음",True)
        browser.close()
    server.shutdown()
    (out/"results.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    print(json.dumps(result,ensure_ascii=False))

if __name__=="__main__":
    main()

