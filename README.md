# 설비 고장 분석기 웹 v2

Next.js에서 분석 조건을 설정하고 결과를 검수합니다. FastAPI가 Python 분석과 Excel 보고서 생성을 실행합니다. 분석 엔진, 기본 분류 규칙, 보고서 템플릿, 예제 파일이 이 저장소에 들어 있습니다. 기본 실행 주소는 `http://localhost:3072`이며, 브라우저와 서버를 같은 컴퓨터에서 사용하는 1인용 구성입니다.

## Windows에서 실행하기

받은 ZIP 전체를 쓰기 가능한 로컬 폴더에 압축 해제한 뒤, 아래 순서로 시작합니다.

| 받은 파일 | 처음 열 때 | 다음부터 열 때 |
| --- | --- | --- |
| 배포용 ZIP (`EFA_Web_Portable_win64_*.zip`) | `EFA_Web_Portable` 폴더에서 **설비 고장 분석기 실행.bat**를 더블클릭합니다. Python과 Node.js가 포함되어 있습니다. | **설비 고장 분석기 실행.bat** |
| 프로젝트 소스 ZIP | 최상위 폴더에서 **setup-windows.bat**를 더블클릭합니다. 인터넷에 연결한 상태에서 `Setup complete`가 표시되면 **설비 고장 분석기 실행.bat**를 엽니다. | **설비 고장 분석기 실행.bat** |

[설비 고장 분석기 실행.bat](<설비 고장 분석기 실행.bat>)를 열면 파일 선택 창이 나타납니다. 파일 탐색기에서 Excel 파일 하나를 **Excel 파일을 여기에 끌어놓으세요** 영역에 놓거나 **파일 선택**을 누릅니다. 브라우저가 열리면 선택한 파일을 확인하고 **분석 실행**을 누릅니다.

다른 파일을 열려면 실행 창에서 `Ctrl+C`로 종료한 뒤 같은 실행기로 다시 선택합니다.

### 소스 설치와 복구

`setup-windows.bat`는 [scripts/setup-windows.ps1](scripts/setup-windows.ps1)을 자동으로 호출합니다. 두 파일은 압축을 푼 폴더 구조 그대로 둡니다.

초기 상태의 Windows 10·11 x64에서 기본 PowerShell로 설치할 수 있습니다. Windows 11 ARM64에서는 x64 에뮬레이션을 사용합니다. Git, WinGet, Microsoft Excel 없이 일반 사용자 권한으로 설치할 수 있습니다.

배치는 사용 가능한 Python 3.11~3.14(x64)와 Node.js 22 이상을 확인합니다. 필요한 런타임이 없으면 공식 Python 3.14와 Node.js 24 LTS를 `runtime/`에 내려받습니다. 이어서 `.venv`에 Python 패키지를 설치하고 `frontend/package-lock.json`의 프런트엔드 의존성을 확인한 뒤 웹 앱을 빌드합니다.

설치가 중단되었거나 소스를 업데이트했으면 `setup-windows.bat`를 다시 실행합니다. Uvicorn 실행 파일이 누락되면 같은 버전을 다시 설치하고, Next.js 실행 파일(`next.cmd`)이 누락되면 프런트엔드 패키지를 다시 설치합니다. 백엔드 앱 로딩과 프런트엔드 빌드가 모두 성공하면 `Setup complete`가 표시됩니다.

### 배포용 ZIP 만들기 (Windows x64 개발 PC)

개발 PC에서 설치와 프런트엔드 빌드를 마칩니다. [공식 Node.js Windows x64 ZIP](https://nodejs.org/en/download)을 풀고 그 안의 `node.exe`를 아래처럼 지정하면 `dist/`에 배포 ZIP이 생성됩니다.

```powershell
.\.venv\Scripts\python.exe scripts/build_portable.py --node "C:\tools\node-win-x64\node.exe"
```

설치 배치가 Node.js를 내려받은 경우에는 `--node ".\runtime\node\node.exe"`를 사용할 수 있습니다.

`dist/`에 생성된 `EFA_Web_Portable_win64_날짜_시간.zip`을 전달합니다. ZIP에는 실행 파일과 함께 `README.md`, `실행 안내.txt`, PDF 사용 가이드가 들어 있습니다.

### 터미널에서 파일 지정 또는 브라우저 업로드

터미널에서 열 파일을 직접 지정할 수 있습니다.

```powershell
.\.venv\Scripts\python.exe run.py --open --source examples/demo_input.xlsx
```

브라우저에서 파일을 업로드할 수 있는 환경에서는 아래 명령이나 [보조 실행 파일](scripts/start-web.bat)을 사용합니다.

```powershell
.\.venv\Scripts\python.exe run.py --open
```

## macOS 또는 Linux에서 시작하기

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
.venv/bin/python run.py --open
```

Linux에서 Excel 보고서에 들어가는 한글 차트 이미지가 깨지면 서버에 NanumGothic 글꼴을 설치합니다. Debian과 Ubuntu에서는 `fonts-nanum` 패키지에 들어 있습니다.

## 사용하기

1. 고장이력의 `.xlsx` 또는 `.xlsm` 파일을 엽니다. 파일 크기 상한은 100 MiB입니다. 연습용으로 [예제 입력](examples/demo_input.xlsx)을 사용할 수 있습니다.
2. 시트·헤더·열 매핑과 분석 조건을 확인한 뒤 분석합니다.
3. **분석 개요 → 주요 고장 현황 → 라인별**에서 정지시간 또는 건수를 선택합니다. 라인 도넛 조각이나 순위표 행을 누르면 해당 라인의 상세설비가 열립니다. 상세설비를 누르면 라인과 상세설비로 좁혀진 고장이력이 열립니다. **전체 라인**으로 라인 선택을 해제할 수 있습니다.
4. **고장이력**에서 검색과 필터를 사용해 원문과 분류를 검수합니다. 임시 분류 선택은 재분석 시 일괄 확정됩니다.
5. 보고서를 브라우저에서 내려받습니다. `.xlsx`는 일반 Excel 형식이고, `.xlsm`은 기존 Excel 검색 및 차트 연동용 VBA가 포함된 형식입니다. 웹 화면에서의 조회와 검수는 브라우저에서 실행됩니다.

도넛은 **고급 조건 → 분석 상위 항목 수**에 따라 상위 조각을 표시합니다. **기타** 조각을 누르면 순위표에서 나머지 항목을 확인할 수 있습니다. 라인 정보가 없는 파일은 라인별 화면에 **미기재**로 표시됩니다. 화면 예시는 [PDF 사용 가이드](<설비 고장 분석기 web 사용가이드.pdf>)를 참고하세요.

확정한 보정과 웹 설정은 기본적으로 `.data/config/`에 저장됩니다. 업로드 파일은 작업 중에 같은 데이터 폴더에 임시 보관합니다. 데이터 폴더를 바꾸려면 실행 전에 `EFA_WEB_DATA_DIR` 환경 변수를 지정합니다. 웹 포트는 `run.py --port 3100`처럼 바꿀 수 있습니다. FastAPI의 내부 포트는 `8765`입니다.

새 웹 프로필은 저장소에 포함된 `config/`의 기본값으로 시작합니다. **기준정보 · 설정 → 명칭 관리**에서 설비·라인 명칭, 그룹, 공장과 팀을 바꾸고 **명칭 저장**을 누르면 웹 프로필에 저장됩니다.
