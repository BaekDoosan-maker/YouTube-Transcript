(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const els = {
    form: $("form"), url: $("url"), clear: $("clear"), submit: $("submit"),
    alert: $("alert"), alertTitle: $("alert-title"), alertMsg: $("alert-msg"),
    skeleton: $("skeleton"), result: $("result"), empty: $("empty"),
    thumb: $("thumb"), thumbLink: $("thumb-link"),
    title: $("v-title"), author: $("v-author"), lang: $("v-lang"), kind: $("v-kind"), avail: $("v-avail"),
    chars: $("s-chars"), charsNs: $("s-chars-ns"), segs: $("s-segs"), dur: $("s-dur"),
    tsToggle: $("ts-toggle"), transcript: $("transcript"),
    copy: $("copy"), download: $("download"), toast: $("toast"),
  };

  const ERROR_TITLES = {
    INVALID_URL: "URL을 확인해주세요",
    TRANSCRIPTS_DISABLED: "자막이 제공되지 않는 영상입니다",
    NO_TRANSCRIPT: "자막이 제공되지 않는 영상입니다",
    LANGUAGE_NOT_AVAILABLE: "선택한 언어의 자막이 없습니다",
    VIDEO_UNAVAILABLE: "영상을 찾을 수 없습니다",
    AGE_RESTRICTED: "연령 제한 영상입니다",
    VIDEO_UNPLAYABLE: "재생할 수 없는 영상입니다",
    REQUEST_BLOCKED: "요청이 일시적으로 제한되었습니다",
    NETWORK: "서버에 연결할 수 없습니다",
  };

  let state = null; // { data, showTs }
  const fmtNum = new Intl.NumberFormat("ko-KR");

  // Client-side check so obviously wrong input fails fast (server validates again).
  const ID_RE = /^[A-Za-z0-9_-]{11}$/;
  function looksLikeYouTube(raw) {
    const v = raw.trim();
    if (ID_RE.test(v)) return true;
    try {
      const u = new URL(/^https?:\/\//i.test(v) ? v : "https://" + v);
      return /(^|\.)youtube(-nocookie)?\.com$|^(www\.)?youtu\.be$/i.test(u.hostname);
    } catch { return false; }
  }

  function fmtTime(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  const clean = (t) => t.replace(/\s+/g, " ").trim();

  function buildText(data, withTs) {
    if (withTs) return data.segments.map((s) => `[${fmtTime(s.start)}] ${clean(s.text)}`).join("\n");
    return data.segments.map((s) => clean(s.text)).join(" ");
  }

  function setLoading(on) {
    els.submit.disabled = on;
    els.submit.classList.toggle("is-loading", on);
    els.submit.querySelector(".btn-label").textContent = on ? "추출 중…" : "스크립트 추출";
    els.skeleton.hidden = !on;
    if (on) { els.result.hidden = true; els.empty.hidden = true; els.alert.hidden = true; }
  }

  function showError(code, message) {
    els.alertTitle.textContent = ERROR_TITLES[code] || "자막을 가져올 수 없습니다";
    els.alertMsg.textContent = message;
    els.alert.hidden = false;
    els.result.hidden = true;
    els.empty.hidden = false;
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => els.toast.classList.remove("show"), 1800);
  }

  function renderTranscript() {
    const { data, showTs } = state;
    const frag = document.createDocumentFragment();
    if (showTs) {
      for (const s of data.segments) {
        const row = document.createElement("div");
        row.className = "seg";
        const a = document.createElement("a");
        a.className = "seg-time";
        a.href = `${data.url}&t=${Math.floor(s.start)}s`;
        a.target = "_blank"; a.rel = "noopener";
        a.title = "이 시점부터 YouTube에서 보기";
        a.textContent = fmtTime(s.start);
        const p = document.createElement("p");
        p.className = "seg-text";
        p.textContent = clean(s.text);
        row.append(a, p);
        frag.append(row);
      }
    } else {
      const p = document.createElement("p");
      p.className = "plain";
      p.textContent = buildText(data, false);
      frag.append(p);
    }
    els.transcript.replaceChildren(frag);

    const text = buildText(data, showTs);
    els.chars.textContent = fmtNum.format(text.length);
    els.charsNs.textContent = fmtNum.format(text.replace(/\s/g, "").length);
  }

  function renderResult(data) {
    state = { data, showTs: els.tsToggle.checked };
    els.thumb.src = data.thumbnail;
    els.thumb.alt = data.title || "영상 썸네일";
    els.thumbLink.href = data.url;
    els.title.textContent = data.title || `영상 ${data.video_id}`;
    els.author.textContent = data.author || "";
    if (data.author_url) els.author.href = data.author_url; else els.author.removeAttribute("href");
    els.lang.textContent = data.language;
    els.kind.textContent = data.is_generated ? "자동 생성 자막" : "직접 등록 자막";
    const last = data.segments[data.segments.length - 1];
    els.segs.textContent = fmtNum.format(data.segments.length);
    els.dur.textContent = fmtTime(last.start + last.duration);
    const others = data.available_languages.map((l) => l.code + (l.generated ? "(자동)" : ""));
    els.avail.textContent = others.length ? `제공 자막: ${[...new Set(others)].join(", ")}` : "";
    renderTranscript();
    els.result.hidden = false;
    els.empty.hidden = true;
    els.transcript.scrollTop = 0;
  }

  async function onSubmit(e) {
    e.preventDefault();
    const url = els.url.value.trim();
    if (!url) { els.url.focus(); showError("INVALID_URL", "유튜브 영상 URL을 입력해주세요."); return; }
    if (!looksLikeYouTube(url)) {
      showError("INVALID_URL", "youtube.com, youtu.be 또는 Shorts 링크만 지원합니다.");
      return;
    }
    const lang = els.form.querySelector('input[name="lang"]:checked').value;

    setLoading(true);
    try {
      const res = await fetch("/api/transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, lang }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const d = body.detail;
        if (d && typeof d === "object" && d.code) showError(d.code, d.message);
        else showError("ERROR", "요청을 처리하지 못했습니다. 입력값을 확인해주세요.");
        return;
      }
      renderResult(body);
    } catch {
      showError("NETWORK", "로컬 서버(localhost:8000)가 실행 중인지 확인해주세요.");
    } finally {
      setLoading(false);
      if (!els.result.hidden) els.empty.hidden = true;
    }
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.append(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }

  function safeFilename(name) {
    return (name || "transcript").replace(/[\\/:*?"<>|\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "transcript";
  }

  els.form.addEventListener("submit", onSubmit);
  els.url.addEventListener("input", () => { els.clear.hidden = !els.url.value; });
  els.clear.addEventListener("click", () => { els.url.value = ""; els.clear.hidden = true; els.url.focus(); });
  els.tsToggle.addEventListener("change", () => {
    if (!state) return;
    state.showTs = els.tsToggle.checked;
    renderTranscript();
  });

  els.copy.addEventListener("click", async () => {
    if (!state) return;
    const ok = await copyText(buildText(state.data, state.showTs));
    toast(ok ? "전체 스크립트를 복사했습니다" : "복사에 실패했습니다");
    if (ok) {
      els.copy.classList.add("done");
      setTimeout(() => els.copy.classList.remove("done"), 1500);
    }
  });

  els.download.addEventListener("click", () => {
    if (!state) return;
    const { data, showTs } = state;
    const header = [
      data.title || data.video_id,
      data.author ? `채널: ${data.author}` : null,
      `URL: ${data.url}`,
      `자막: ${data.language}${data.is_generated ? " (자동 생성)" : ""}`,
      "",
    ].filter((l) => l !== null).join("\n");
    const blob = new Blob([header + "\n" + buildText(data, showTs) + "\n"], { type: "text/plain;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob),
      download: `${safeFilename(data.title)} [${data.video_id}].txt`,
    });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("TXT 파일을 다운로드했습니다");
  });

  // Allow ?url=... deep link
  const qp = new URLSearchParams(location.search).get("url");
  if (qp) { els.url.value = qp; els.clear.hidden = false; els.form.requestSubmit(); }
})();
