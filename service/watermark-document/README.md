# 문서여백 배포본 도구

브라우저에서 PDF를 처리해 민감정보 후보 검토, 선택 영역 가림, 한글 텍스트 재매핑, 수신처별 여백 표시, AES-256 PDF 발급, SHA-256 발급기록을 수행하는 정적 웹 앱입니다.

## 구성

- `dist/` 정적 웹 앱과 MuPDF.js WebAssembly 엔진
- `local_workstation.py` 오프라인 로컬 실행 및 ZIP 패키징
- `evaluation/verify_korean_issue.py` 로컬 발급 경로 재현 스크립트
- `evaluation/results.json` 이전 기능 평가 요약

MuPDF.js는 AGPL-3.0 라이선스입니다. `dist/vendor/mupdf/LICENSE`와 함께 포함했고, 브라우저에서 사용되는 소스 및 WASM 파일도 함께 배포합니다.

## 오프라인 실행

Python 3가 설치된 Windows PC에서 프로젝트 폴더의 `local_workstation.py`를 실행하면 기본 브라우저가 열립니다.

```powershell
py -3 local_workstation.py
```

오프라인 ZIP 패키지를 만들려면 다음 명령을 사용합니다.

```powershell
py -3 local_workstation.py --package watermark-document.zip
```

`dist/`를 정적 호스팅에 배포할 수도 있습니다.

## 처리 범위

PDF를 서버로 업로드하지 않고 브라우저 안에서 변환합니다. PDF에서 선택 가능한 텍스트의 형식 기반 후보를 제시합니다. 스캔 페이지와 이미지 속 정보는 담당자가 직접 검토해 가려야 할 수 있습니다. 이미지에서 읽을 수 있는 내용은 OCR이나 시각 언어 모델로 복원될 수 있습니다. 이 기능은 기관 계정, 결재, 발송 경로 통제를 대체하지 않습니다.

## 기능 재현 평가

평가 스크립트는 공개 PDF 경로, 새 결과 디렉터리 순서로 인수를 받습니다. 재현에는 Python 패키지 `PyMuPDF`, `numpy`, `playwright`와 Microsoft Edge가 필요합니다.

```powershell
py -3 evaluation/verify_korean_issue.py C:\path\public.pdf C:\path\new-output
```

결과 디렉터리는 실행 전 존재하지 않아야 합니다. 이 스크립트는 실제 UI를 사용하므로 사용자 환경에 설치된 Edge를 구동합니다. `results.json`은 공개 공고 PDF 및 합성 문서의 이전 실행 결과입니다.
