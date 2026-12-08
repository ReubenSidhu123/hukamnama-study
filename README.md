# Hukamnama · Daily Gurbani Study

A deliberately quiet, installable web app for serious daily study of the Hukamnama from Sri Harmandir Sahib.

## Product principles

1. **Gurbani first.** Verbatim Gurmukhi is always the primary layer.
2. **Roman transliteration second.** It is a reading aid, never presented as scripture.
3. **Commentary is visibly separate.** Translation, vichaar and AI-generated study material never masquerade as Gurbani.
4. **Late is better than wrong.** The app checks the daily source SHA-256 before rendering Gurbani.
5. **Simple UI, deep content.** Built for three family members who want serious study rather than beginner summaries.
6. **Repetition without gamification.** Spaced review, no streak pressure or spiritual scoring.

## How it works

- The browser calls `https://api.gurbanisoul.com/v1/hukamnama/today` directly.
- The returned Gurmukhi lines are joined with `\n` and checked against `range_sha256` before being displayed.
- A scheduled GitHub Action generates one shared commentary file per Amritsar date and stores it in `data/YYYY-MM-DD.json`.
- The OpenAI API key exists only as a GitHub Actions secret; it is never shipped to the browser.
- Each phone stores its own studied days and spaced-review schedule in local storage.
- No user database or account system is required for v1.

## Audio

The Today screen includes a custom play/pause, 10-second rewind and scrub control for SGPC's official daily Mukhwak audio. Gurbani is never synthesized by the app. If the official audio cannot be reached, the app links back to SGPC's Mukhwak page.

Background simran is intentionally not bundled in v1: it will only be added from a clearly permitted source, will default to off, and will pause or duck whenever the Hukamnama audio is playing.

## Daily study structure

The generated study layer contains:

- central teaching
- structural/shabad context
- Rahao focus where present
- close translation and line-by-line vichaar
- key Gurbani vocabulary with contextual nuance
- deeper Gurmat connections
- what Guru Sahib is trying to change in the listener
- advanced integrated vichaar
- one practical reflection
- retrieval questions for later spaced review
- corpus-verified related Gurbani search results

## Setup

1. Put these files in a GitHub repository.
2. In **Settings → Secrets and variables → Actions**, add repository secret `OPENAI_API_KEY`.
3. Optionally add repository variable `OPENAI_MODEL`; otherwise the workflow uses `gpt-6.2-sol`.
4. In **Settings → Pages**, choose **GitHub Actions** as the source.
5. Run **Daily Hukamnama study** once manually to confirm generation.
6. Open the Pages URL on each phone and use **Add to Home screen / Install app**.

## Local preview

No build step or npm install is needed:

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Data boundaries

`source` in each daily JSON file is the external Hukamnama record and is not model-generated. `study` is commentary generated from that verified source package. `related_gurbani` is retrieved from the Gurbani corpus search API after generation and therefore remains distinguishable from commentary.

## Planned next refinements

- stronger schema validation for generated commentary
- optional comparison of multiple established translations/teekaa
- better retrieval of shabad-wide grammatical notes
- install icons in additional raster sizes
- optional encrypted progress sync only if the family actually wants cross-device continuity
