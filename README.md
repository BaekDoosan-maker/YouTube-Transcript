# YouTube Transcript

유튜브 영상 URL을 입력하면 공개된 **한국어 · 영어 자막**을 전체 스크립트로 추출하는 로컬 웹 애플리케이션입니다.
유료 API 없이 [`youtube-transcript-api`](https://github.com/jdepoix/youtube-transcript-api)와 YouTube 공개 oEmbed만 사용합니다.

## 기능

- 일반 영상(`watch?v=`), Shorts(`/shorts/`), `youtu.be`, `embed`, `live` URL 및 11자리 영상 ID 지원
- 영상 ID 자동 추출
- 자막 언어 선택: 자동(한국어 → 영어 순), 한국어, English
  - 직접 등록된 자막을 자동 생성 자막보다 우선 사용
- 전체 스크립트 출력, 타임스탬프 표시 ON/OFF (타임스탬프 클릭 시 해당 시점의 YouTube 영상 열기)
- 전체 텍스트 복사, TXT 파일 다운로드 (현재 타임스탬프 설정 반영)
- 글자 수 / 공백 제외 글자 수 / 구간 수 / 영상 길이 표시
- 영상 정보(썸네일, 제목, 채널, 자막 종류) 표시
- 로딩 상태(버튼 스피너 + 스켈레톤 UI)
- 오류 안내: 잘못된 URL, 자막 비활성화, 해당 언어 자막 없음(제공 언어 목록 표시), 비공개·삭제 영상, 연령 제한, 재생 불가, YouTube 요청 제한 등

## 기술 스택

| 구분 | 사용 기술 |
| --- | --- |
| Backend | Python 3.11, FastAPI, Uvicorn |
| Frontend | HTML, CSS, Vanilla JavaScript (빌드 과정 없음) |
| 자막 추출 | youtube-transcript-api |

## 프로젝트 구조

```
YouTube Transcript/
├── main.py            # FastAPI 서버 (API + 정적 파일 제공)
├── requirements.txt
├── static/
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── README.md
```

## 설치

```bash
cd ~/IdeaProjects/"YouTube Transcript"

# 가상환경 생성 (Python 3.10 이상 권장)
python3.11 -m venv .venv
source .venv/bin/activate

pip install -r requirements.txt
```

## 실행

```bash
source .venv/bin/activate
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

브라우저에서 <http://localhost:8000> 을 엽니다.

- API 문서(Swagger): <http://localhost:8000/docs>
- 상태 확인: <http://localhost:8000/api/health>

## API

`POST /api/transcript`

```json
{ "url": "https://youtu.be/9bZkp7q19f0", "lang": "auto" }
```

`lang`: `auto` | `ko` | `en`

성공 응답 예시:

```json
{
  "video_id": "9bZkp7q19f0",
  "title": "PSY - GANGNAM STYLE(강남스타일) M/V",
  "author": "officialpsy",
  "language": "Korean (auto-generated)",
  "language_code": "ko",
  "is_generated": true,
  "available_languages": [{ "code": "ko", "name": "Korean (auto-generated)", "generated": true }],
  "segments": [{ "start": 0.0, "duration": 2.5, "text": "..." }]
}
```

실패 시 `{"detail": {"code": "...", "message": "..."}}` 형식으로 응답합니다.

| code | 의미 |
| --- | --- |
| `INVALID_URL` | 유튜브 URL이 아님 |
| `TRANSCRIPTS_DISABLED` / `NO_TRANSCRIPT` | 자막 미제공 |
| `LANGUAGE_NOT_AVAILABLE` | 한국어/영어 자막 없음 (제공 언어 안내) |
| `VIDEO_UNAVAILABLE` | 비공개·삭제·잘못된 영상 |
| `AGE_RESTRICTED` / `VIDEO_UNPLAYABLE` | 연령 제한 · 지역 제한 · 멤버십 전용 |
| `REQUEST_BLOCKED` | YouTube가 요청을 일시적으로 제한 (HTTP 429) |

## 참고 및 제한 사항

- 영상에 **공개된 자막(직접 등록 또는 자동 생성)이 있는 경우에만** 추출할 수 있습니다. 음성 인식(STT)은 하지 않습니다.
- 한국어/영어 자막이 없는 영상은 자동 번역하지 않고, 제공되는 자막 언어를 안내합니다.
  (YouTube 자동 번역 엔드포인트는 요청 제한(429)이 잦아 안정적이지 않습니다.)
- 짧은 시간에 많은 요청을 보내면 YouTube가 IP를 일시적으로 제한할 수 있습니다. 개인 용도로 적정량만 사용하세요.
- 추출한 스크립트는 개인 학습·참고용으로 사용하고, 저작권과 YouTube 이용약관을 준수해주세요.
