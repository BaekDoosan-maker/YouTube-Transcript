"""YouTube Transcript — FastAPI backend.

Extracts publicly available captions (Korean / English) from YouTube videos
using youtube-transcript-api. No paid APIs are used.
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from youtube_transcript_api import (
    AgeRestricted,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    PoTokenRequired,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeTranscriptApi,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="YouTube Transcript", version="1.0.0")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

ytt = YouTubeTranscriptApi()

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}


def extract_video_id(raw: str) -> str | None:
    """Extract an 11-char video ID from watch / shorts / youtu.be / embed / live URLs."""
    value = (raw or "").strip()
    if not value:
        return None
    if VIDEO_ID_RE.match(value):
        return value

    if not re.match(r"^https?://", value, re.I):
        value = "https://" + value
    try:
        parsed = urllib.parse.urlparse(value)
    except ValueError:
        return None

    host = (parsed.hostname or "").lower()
    parts = [p for p in parsed.path.split("/") if p]
    candidate: str | None = None

    if host in ("youtu.be", "www.youtu.be"):
        candidate = parts[0] if parts else None
    elif host in YOUTUBE_HOSTS:
        if parsed.path == "/watch":
            candidate = urllib.parse.parse_qs(parsed.query).get("v", [None])[0]
        elif len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v", "e"):
            candidate = parts[1]

    if candidate and VIDEO_ID_RE.match(candidate):
        return candidate
    return None


def fetch_video_info(video_id: str) -> dict:
    """Public oEmbed endpoint (no API key). Failure here is non-fatal."""
    info = {
        "title": None,
        "author": None,
        "author_url": None,
        "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
    }
    url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode(
        {"url": f"https://www.youtube.com/watch?v={video_id}", "format": "json"}
    )
    try:
        with urllib.request.urlopen(url, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        info.update(
            title=data.get("title"),
            author=data.get("author_name"),
            author_url=data.get("author_url"),
        )
    except Exception:
        pass
    return info


class TranscriptRequest(BaseModel):
    url: str = Field(..., max_length=2048)
    lang: Literal["auto", "ko", "en"] = "auto"


LANG_PRIORITY = {"auto": ["ko", "en"], "ko": ["ko"], "en": ["en"]}


def error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/transcript")
def get_transcript(req: TranscriptRequest) -> dict:
    video_id = extract_video_id(req.url)
    if not video_id:
        raise error(400, "INVALID_URL", "올바른 유튜브 URL이 아닙니다. 일반 영상, Shorts, youtu.be 링크를 입력해주세요.")

    wanted = LANG_PRIORITY[req.lang]

    try:
        transcript_list = ytt.list(video_id)
        available = [
            {
                "code": t.language_code,
                "name": t.language,
                "generated": t.is_generated,
            }
            for t in transcript_list
        ]
        try:
            # Manually created tracks are preferred over auto-generated ones by the library.
            transcript = transcript_list.find_transcript(wanted)
        except NoTranscriptFound:
            # YouTube rate-limits its machine-translation endpoint (HTTP 429), so we
            # do not auto-translate; we tell the user which languages exist instead.
            names = ", ".join(sorted({a["name"] for a in available})) or "없음"
            label = {"ko": "한국어", "en": "영어"}
            raise error(
                404,
                "LANGUAGE_NOT_AVAILABLE",
                f"{'/'.join(label[w] for w in wanted)} 자막이 제공되지 않는 영상입니다. (제공 자막: {names})",
            )

        fetched = transcript.fetch()
    except HTTPException:
        raise
    except TranscriptsDisabled:
        raise error(404, "TRANSCRIPTS_DISABLED", "이 영상은 자막이 비활성화되어 있거나 자막을 제공하지 않습니다.")
    except NoTranscriptFound:
        raise error(404, "NO_TRANSCRIPT", "이 영상에서 한국어/영어 자막을 찾을 수 없습니다.")
    except AgeRestricted:
        raise error(403, "AGE_RESTRICTED", "연령 제한 영상은 로그인 없이 자막을 추출할 수 없습니다.")
    except (VideoUnavailable, InvalidVideoId):
        raise error(404, "VIDEO_UNAVAILABLE", "영상을 찾을 수 없습니다. 비공개·삭제된 영상이거나 잘못된 주소입니다.")
    except VideoUnplayable:
        raise error(403, "VIDEO_UNPLAYABLE", "재생할 수 없는 영상입니다(지역 제한, 멤버십 전용 등).")
    except (RequestBlocked, IpBlocked):
        raise error(429, "REQUEST_BLOCKED", "YouTube가 현재 네트워크의 요청을 일시적으로 제한했습니다. 잠시 후 다시 시도해주세요.")
    except PoTokenRequired:
        raise error(502, "PO_TOKEN_REQUIRED", "YouTube 보호 정책으로 이 영상의 자막을 가져올 수 없습니다.")
    except CouldNotRetrieveTranscript:
        raise error(502, "FETCH_FAILED", "자막을 가져오지 못했습니다. 잠시 후 다시 시도해주세요.")
    except Exception:
        raise error(500, "INTERNAL_ERROR", "알 수 없는 오류가 발생했습니다. 네트워크 상태를 확인하고 다시 시도해주세요.")

    segments = [
        {"start": round(s.start, 3), "duration": round(s.duration, 3), "text": s.text}
        for s in fetched.snippets
        if s.text and s.text.strip()
    ]
    if not segments:
        raise error(404, "EMPTY_TRANSCRIPT", "자막 데이터가 비어 있습니다.")

    info = fetch_video_info(video_id)
    return {
        "video_id": video_id,
        "url": f"https://www.youtube.com/watch?v={video_id}",
        **info,
        "language": fetched.language,
        "language_code": fetched.language_code,
        "is_generated": fetched.is_generated,
        "available_languages": available,
        "segments": segments,
    }
