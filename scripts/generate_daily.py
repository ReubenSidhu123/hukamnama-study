#!/usr/bin/env python3
"""Build one versioned daily Gurbani study lesson.

Source Gurbani is never generated. The script:
1. fetches the Sri Harmandir Sahib Hukamnama record,
2. verifies its SHA-256 over verbatim Gurmukhi,
3. optionally fetches corpus concept/related context,
4. asks the OpenAI Responses API only for the commentary layer,
5. validates the JSON shape and stores source + commentary separately.
"""
from __future__ import annotations
import hashlib
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
HUKAM_URL = "https://api.gurbanisoul.com/v1/hukamnama/today"
CORPUS_BASE = "https://gurbanisoul.com/api/v1"
OPENAI_URL = "https://api.openai.com/v1/responses"
MODEL = os.environ.get("OPENAI_MODEL", "gpt-6.2-sol")
EFFORT = os.environ.get("OPENAI_REASONING_EFFORT", "high")


def get_json(url: str, timeout: int = 30) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "hukamnama-study/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def verify_hukam(day: dict) -> None:
    if day.get("status") != "published":
        raise RuntimeError(f"Hukamnama is {day.get('status', 'unavailable')}")
    lines = day.get("lines") or []
    if not lines:
        raise RuntimeError("Published record had no lines")
    text = "\n".join(line["gurmukhi"] for line in lines)
    actual = hashlib.sha256(text.encode("utf-8")).hexdigest()
    if actual != day.get("range_sha256"):
        raise RuntimeError("Gurbani integrity hash did not match; refusing to publish")


def optional_context(day: dict) -> dict:
    context: dict = {}
    ids = ",".join(str(x["id"]) for x in day.get("lines", []) if x.get("id") is not None)
    if ids:
        try:
            context["line_concepts"] = get_json(f"{CORPUS_BASE}/line_concepts?{urllib.parse.urlencode({'ids': ids})}")
        except Exception as exc:
            context["line_concepts_error"] = str(exc)
    comp_id = day.get("comp_id")
    if comp_id is not None:
        try:
            context["related"] = get_json(f"{CORPUS_BASE}/related?{urllib.parse.urlencode({'comp_id': comp_id})}")
        except Exception as exc:
            context["related_error"] = str(exc)
    return context


SYSTEM = """You are preparing a serious daily Gurbani study lesson for three Sikh family members who already have meaningful familiarity with Gurbani; one is deeply studied and the other two are also beyond beginner level.

Non-negotiable rules:
- The supplied Gurmukhi is immutable source scripture. Never rewrite, modernise, correct or invent Gurbani.
- Do not output replacement Gurbani. Refer to source line numbers/references instead.
- Distinguish what the text directly says from interpretive explanation, traditional Sikh understanding, and your own explanatory analogy.
- Do not flatten Gurmat terms into one English word where context has layers. Explain semantic range when useful.
- Treat Rahao as structurally important when present; do not mechanically call it a Western-style chorus.
- Avoid sectarian certainty where interpretations differ. State uncertainty concisely.
- Do not invent historical claims, etymologies, grammar, Ang references or cross-references.
- The app already shows Dr Sant Singh Khalsa's translation as a labelled reference layer. Your close translations may differ, but explain nuance rather than claiming sole correctness.
- Focus on what Guru Sahib is changing in the listener's perception, orientation and conduct.
- Be spiritually serious, precise, readable and non-patronising. No generic wellness language.

Return ONLY valid JSON, with no Markdown fences or prose outside the JSON."""


def expected_shape() -> dict:
    return {
        "title": "short interpretive title",
        "central_teaching": "2-4 substantial sentences",
        "context": "structure, voice, movement of the shabad; no invented history",
        "rahao_focus": "why the Rahao line matters here, or empty string if none",
        "line_by_line": [
            {
                "source_line": "1-based verse number among non-heading Gurbani lines",
                "reference": "short descriptive label",
                "close_translation": "precise natural rendering",
                "vichaar": "deep explanation",
                "words": [
                    {"term": "exact Gurmukhi word from this line", "transliteration": "Roman reading", "meaning": "meaning and nuance in this line"}
                ]
            }
        ],
        "key_words": [
            {"term": "Gurmukhi term copied exactly from source", "transliteration": "Roman reading", "meaning_in_context": "meaning here", "nuance": "semantic/spiritual nuance"}
        ],
        "gurmat_connections": [
            {"concept": "e.g. Naam / Hukam / Haumai / Sehaj", "explanation": "how the shabad develops or qualifies it"}
        ],
        "listener_transformation": "what understanding or habit of consciousness the shabad challenges and redirects",
        "deeper_vichaar": "integrated advanced discussion without padding",
        "reflection": "one concrete, non-trivial reflection to carry into the day",
        "review_cards": [
            {"id": "stable-short-id", "tag": "concept", "prompt": "retrieval question", "answer": "concise but substantive answer"}
        ],
        "cross_reference_queries": ["2-4 short corpus search queries, not citations"]
    }


def build_prompt(day: dict, context: dict) -> str:
    compact_lines = [
        {
            "n": i + 1,
            "id": l.get("id"),
            "ang": l.get("ang"),
            "gurmukhi": l.get("gurmukhi"),
            "translit": l.get("translit"),
            "en_reference": l.get("en"),
            "is_heading": l.get("is_heading"),
            "is_rahao": l.get("is_rahao"),
            "author": l.get("author"),
        }
        for i, l in enumerate(day["lines"])
    ]
    payload = {
        "date_amritsar": day["amritsar_date"],
        "citation": day.get("citation"),
        "raag": day.get("raag"),
        "author": day.get("author"),
        "lines": compact_lines,
        "corpus_context": context,
        "required_json_shape": expected_shape(),
    }
    return "Prepare today's study lesson from this verified source package:\n" + json.dumps(payload, ensure_ascii=False)


def response_text(obj: dict) -> str:
    chunks = []
    for item in obj.get("output", []):
        if item.get("type") != "message":
            continue
        for content in item.get("content", []):
            if content.get("type") == "output_text" and content.get("text"):
                chunks.append(content["text"])
    if not chunks:
        raise RuntimeError("OpenAI response contained no output_text")
    return "\n".join(chunks).strip()


def call_openai(prompt: str) -> dict:
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise RuntimeError("OPENAI_API_KEY is not configured")
    body = {
        "model": MODEL,
        "reasoning": {"effort": EFFORT},
        "input": [
            {"role": "system", "content": [{"type": "input_text", "text": SYSTEM}]},
            {"role": "user", "content": [{"type": "input_text", "text": prompt}]},
        ],
        "max_output_tokens": 10000,
    }
    req = urllib.request.Request(
        OPENAI_URL,
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "hukamnama-study/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            raw = json.load(r)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"OpenAI HTTP {exc.code}: {body[:1200]}") from exc
    text = response_text(raw)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start:end+1])
        raise


def validate_study(study: dict) -> None:
    required = ["title", "central_teaching", "line_by_line", "key_words", "gurmat_connections", "listener_transformation", "reflection", "review_cards"]
    missing = [k for k in required if k not in study]
    if missing:
        raise RuntimeError("Generated study missing fields: " + ", ".join(missing))
    if len(study.get("review_cards", [])) < 3:
        raise RuntimeError("Generated study needs at least three review cards")


def corpus_search(query: str, limit: int = 4) -> list[dict]:
    url = f"{CORPUS_BASE}/search?" + urllib.parse.urlencode({"q": query, "mode": "auto", "limit": limit})
    try:
        return get_json(url).get("results", [])
    except Exception:
        return []


def verified_related(study: dict, day: dict) -> list[dict]:
    out, seen = [], set()
    own_comp = day.get("comp_id")
    for query in (study.get("cross_reference_queries") or [])[:4]:
        for r in corpus_search(str(query), 4):
            if r.get("comp_id") == own_comp or r.get("id") in seen:
                continue
            if not r.get("gurmukhi"):
                continue
            seen.add(r.get("id"))
            out.append({k: r.get(k) for k in ("id", "ang", "comp_id", "author", "raag", "gurmukhi", "translit", "en")})
            if len(out) >= 5:
                return out
    return out


def write_day(day: dict, study: dict, related: list[dict]) -> pathlib.Path:
    DATA.mkdir(parents=True, exist_ok=True)
    date = day["amritsar_date"]
    doc = {
        "schema_version": 1,
        "source": day,
        "study": study,
        "related_gurbani": related,
        "generation": {
            "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "model": MODEL,
            "reasoning_effort": EFFORT,
            "commentary_version": 1,
            "note": "Gurbani/source fields are API data; study fields are generated commentary.",
        },
    }
    path = DATA / f"{date}.json"
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (DATA / "latest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index_path = DATA / "index.json"
    try:
        index = json.loads(index_path.read_text(encoding="utf-8"))
    except Exception:
        index = {"days": []}
    entry = {"date": date, "ang": day.get("ang"), "raag": day.get("raag"), "author": day.get("author"), "range_sha256": day.get("range_sha256")}
    days = [x for x in index.get("days", []) if x.get("date") != date]
    days.append(entry)
    days.sort(key=lambda x: x["date"], reverse=True)
    index_path.write_text(json.dumps({"days": days}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def main() -> int:
    day = get_json(HUKAM_URL)
    if day.get("status") != "published":
        print(f"No lesson generated: {day.get('status')}")
        return 0
    verify_hukam(day)
    if not os.environ.get("OPENAI_API_KEY"):
        print("OPENAI_API_KEY is not configured; verified live Gurbani remains available, skipping commentary generation.")
        return 0
    path = DATA / f"{day['amritsar_date']}.json"
    if path.exists() and not os.environ.get("FORCE_REGENERATE"):
        existing = json.loads(path.read_text(encoding="utf-8"))
        if existing.get("generation", {}).get("locked"):
            print(f"Curated lesson is locked: {path.name}")
            return 0
        if existing.get("source", {}).get("range_sha256") == day.get("range_sha256") and existing.get("study"):
            print(f"Already current: {path.name}")
            return 0
    context = optional_context(day)
    prompt = build_prompt(day, context)
    last = None
    for attempt in range(2):
        try:
            study = call_openai(prompt + ("\nYour previous output was invalid JSON. Return the required JSON object only." if attempt else ""))
            validate_study(study)
            related = verified_related(study, day)
            out = write_day(day, study, related)
            print(f"Wrote {out}")
            return 0
        except Exception as exc:
            last = exc
            if attempt == 0:
                time.sleep(2)
    raise RuntimeError(f"Generation failed after retry: {last}")

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        print(f"HTTP {exc.code}: {body}", file=sys.stderr)
        raise
