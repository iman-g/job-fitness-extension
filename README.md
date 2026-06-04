# Job Fitness Analyzer

A Chromium browser extension that delivers contextual, schema-enforced job fitness analysis and custom executive cover letters directly inside your browser — powered by Google's Gemini generative model family, with zero backend infrastructure and full local data sovereignty.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Architecture & Engineering Highlights](#architecture--engineering-highlights)
- [Deterministic Evaluation Rubric](#deterministic-evaluation-rubric)
- [Data Integrity & JSON Schema Enforcement](#data-integrity--json-schema-enforcement)
- [Cover Letter Generation Engine](#cover-letter-generation-engine)
- [Application History & Export](#application-history--export)
- [Model Selection](#model-selection)
- [Privacy & Decentralization](#privacy--decentralization)
- [Installation](#installation)
- [Permissions Justification](#permissions-justification)
- [Project Structure](#project-structure)

---

## Project Overview

Job Fitness Analyzer is a Manifest V3 Chromium extension that captures the text of any job posting, cross-references it against a user-supplied CV and LinkedIn profile, and returns a structured, numerically grounded fitness score alongside three concrete match signals, three concrete gap signals, and a fully formatted, role-specific cover letter — all rendered inline in the browser toolbar popup with no page navigation required.

All inference runs against Google's Gemini API using a strict JSON response schema enforced at the API layer. There is no intermediary server. No scraped data leaves the user's machine except for the single structured prompt sent directly to Google's `generativelanguage.googleapis.com` endpoint using the user's own API key.

The extension is built to function as a professional decision-support tool: every output field is schema-validated, every fitness score is arithmetically derived, and every cover letter is generated against a documented prompt contract that prohibits hallucinated facts, generic language, and AI stylistic fingerprints.

---

## Architecture & Engineering Highlights

### Bring Your Own Key (BYOK) — Zero-Trust Security Model

The extension implements a strict BYOK pattern. The user supplies their own Google AI Studio API key, which is written exclusively to `chrome.storage.local` on their local machine. The key is read at call time by the background service worker and appended as a query parameter directly to the Google endpoint. It is never logged, never relayed through a proxy, and never transmitted to any server other than `generativelanguage.googleapis.com`.

This design eliminates the entire class of supply-chain credential exposure risks that exist in SaaS-backed extensions. There is no authentication layer to breach, no database to exfiltrate, and no session token to intercept. The tradeoff is explicit: the user is responsible for their own key's security, and the Settings page surfaces this clearly.

`chrome.storage.local` is used over `chrome.storage.sync` deliberately — sync storage replicates values to Google's servers across devices, which would route the API key through an additional third-party system. Local storage keeps it on-device only.

### Manifest V3 Background Service Worker

The extension is built on the Manifest V3 architecture, which isolates all privileged API communication inside a sandboxed background service worker (`background.js`). The popup and options pages communicate with the worker exclusively through Chrome's `runtime.sendMessage` / `sendResponse` message-passing channel — they hold no API key in memory and cannot make direct network calls to Gemini. This separation of concerns enforces least-privilege access at the browser runtime level.

The service worker pattern also means the extension carries zero persistent background process overhead. The worker is instantiated on demand, executes the Gemini request pipeline, appends the result to local history, and terminates.

Text capture uses `chrome.scripting.executeScript` with a function reference rather than an inline string, satisfying MV3's strict Content Security Policy. Capture applies a two-tier strategy — user selection takes priority over full-page `innerText`, the latter of which respects CSS visibility rules to suppress hidden navigation and ad markup from the prompt context.

### Native Integration with Gemini's High-Throughput Flash Network

The endpoint construction is fully dynamic. Users select from a curated model set in the settings interface, and the selected model string is stored in `chrome.storage.local` under the key `geminiModel`. The service worker reads this value at analysis time and assembles the target URL as:

```
https://generativelanguage.googleapis.com/v1beta/models/{SELECTED_MODEL}:generateContent
```

| Model | Profile |
|---|---|
| `gemini-3.5-flash` | Gold Standard — High Speed & High Intelligence |
| `gemini-3.1-flash-lite` | Ultra-Fast & High Rate Limit |
| `gemini-2.5-flash` | Balanced & Stable |
| `gemini-2.5-pro` | Deep Analysis & Premium Writing |
| `gemini-3.1-pro-preview` | Frontier Reasoning |

Switching models requires no code changes and takes effect immediately on the next analysis run. The fallback default is `gemini-3.5-flash`.

---

## Deterministic Evaluation Rubric

A core design constraint of this extension is that `fitness_percentage` must be **arithmetically derived**, not estimated by the model based on vague qualitative impressions.

The prompt embeds the following explicit calculation contract:

> Identify exactly **10 distinct technical or soft requirements** from the job text. Assign **10 points** for a perfect match, **5 points** for a partial match, and **0 points** for a definitive gap. Sum these points to determine the final `fitness_percentage`.

This 10-point bucket mechanism produces a score that is:

- **Bounded** — the maximum output is 100, derived from 10 × 10
- **Decomposable** — each of the 10 requirements maps to a discrete bucket with three defined point values (0, 5, 10)
- **Auditable** — the fit and gap reason arrays surface the evidence behind the score, making the derivation inspectable
- **Resistant to score inflation** — the model cannot return 85% on a weak match without explicitly violating the arithmetic contract embedded in the prompt

This rubric eliminates the most common failure mode in LLM-based screening tools, where fitness scores drift toward uniformly high values because the model optimises for positive framing in the absence of a hard numerical constraint.

---

## Data Integrity & JSON Schema Enforcement

All Gemini requests are sent with `responseMimeType: "application/json"` and a fully specified `responseSchema` object passed in the `generationConfig` block. This enforces output structure at the API sampling layer — not as a post-hoc parsing heuristic.

The enforced schema guarantees the following output contract on every response:

```
{
  fitness_percentage  : integer
  fit_reasons         : string[3..3]
  gap_reasons         : string[3..3]
  cover_letter        : string
  draft_notes: {
    assumptions_made           : string[]
    vague_areas                : string[]
    weakest_sentence_rationale : string
    improvement_suggestion     : string
  }
}
```

All top-level fields and all `draft_notes` sub-fields are marked `required`. This means:

| Without schema enforcement | With schema enforcement |
|---|---|
| Model may wrap JSON in a markdown code fence | Impossible — plain JSON only |
| Array lengths vary between calls | Impossible — `minItems`/`maxItems` are hard constraints |
| Fields may be missing or renamed | Impossible — `required` is enforced at the API layer |
| Requires defensive parsing with try/catch | `JSON.parse` on a guaranteed-valid string |

The `draft_notes` object surfaces the model's own uncertainty signals — assumptions made, vague areas, and a self-critique of the weakest generated sentence — giving the user a quality audit layer without a second API call. These are rendered in a collapsible accordion in the popup UI so they are available on demand without cluttering the primary output.

---

## Cover Letter Generation Engine

Cover letters are generated against a structured, documented prompt contract — not a generic instruction. Key engineering decisions in the prompt layer:

- **Fact-anchored output** — the model is explicitly prohibited from inventing metrics, dates, or achievements not present in the supplied CV. Claims that would benefit from a number but have no CV source must be written without one, not estimated.
- **Dynamic salutation extraction** — the model scans the job description for an explicit company name or recruiter name and uses it directly in the greeting (e.g. `Dear AKD Recruitment Team,`). Falls back to `Dear Hiring Team,` only when no name can be derived.
- **Anti-pattern suppression** — a documented blocklist in the prompt prevents AI stylistic fingerprints: tricolons, `"Not only X but also Y"` constructions, `"leverage"`, `"spearheaded"`, `"passionate about"`, and `"I am excited to apply"` openers.
- **Register targeting** — output is calibrated for Netherlands / EU professional norms: restrained, direct, substance over hype, 360–400 words.
- **Work authorisation** — a single plain-language sentence about unrestricted working rights is injected near the close without apologetic framing.
- **Structural freedom within constraints** — the model is instructed to let the strongest candidate-to-role match drive paragraph structure rather than following a rigid template.
- **Sign-off** — always rendered as `Sincerely,\nIman Ghotbi` with no additional whitespace or trailing title.

---

## Application History & Export

Every successful analysis appends a structured record to a `jobHistory` array in `chrome.storage.local`:

| Field | Source |
|---|---|
| `date` | `new Date().toLocaleDateString()` at run time |
| `company` | Parsed from active tab title |
| `jobTitle` | Parsed from active tab title |
| `score` | `fitness_percentage` from the Gemini response |
| `url` | Active tab URL |
| `cover_letter` | Full cover letter text from the Gemini response |

The history table in the popup renders entries in reverse-chronological order. The **Export to CSV** button converts the full history array into a standards-compliant RFC 4180 CSV — all fields are double-quote wrapped, internal double quotes are escaped as `""`, and paragraph breaks within the cover letter cell are safely contained within the quoted boundary. The file downloads as `job_applications_log.csv`.

---

## Model Selection

Model selection is a first-class setting in the options page. The selected model string persists to `chrome.storage.local` under the key `geminiModel`. The background service worker reads this value on every analysis run and assembles the endpoint URL dynamically. No restart or reload is required after changing the model; the new selection takes effect on the next Analyze click.

---

## Privacy & Decentralization

This extension has no backend, no analytics pipeline, no telemetry, and no accounts.

**100% of user data — API credentials, CV text, LinkedIn profile text, model preferences, and the full application history log — is stored exclusively in `chrome.storage.local` on the user's own machine.** This storage is sandboxed to the extension and is inaccessible to any website or external script.

The only outbound network call the extension makes is a direct POST to:

```
https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={user_key}
```

This call carries the user's CV, LinkedIn profile, and the scraped job description as part of the prompt payload. Users should review Google's [Gemini API data usage policies](https://ai.google.dev/gemini-api/terms) before use.

No other third-party domain is contacted at any point during the extension's lifecycle.

---

## Installation

This extension is not published to the Chrome Web Store. Load it directly from source in developer mode.

**Prerequisites**

- Google Chrome, Microsoft Edge, or any Chromium-based browser
- A Google AI Studio API key — available free at [aistudio.google.com](https://aistudio.google.com)

**Steps**

1. Clone the repository

   ```bash
   git clone https://github.com/your-username/job-fitness-extension.git
   ```

2. Open the Extensions management page

   Navigate to `chrome://extensions` in Chrome (or `edge://extensions` in Edge).

3. Enable Developer Mode

   Toggle the **Developer mode** switch in the top-right corner of the page.

4. Load the extension

   Click **Load unpacked** and select the root `job-fitness-extension/` directory — the folder containing `manifest.json`.

5. Configure your settings

   Click the extension icon in the browser toolbar, then click **Settings**. Enter your Gemini API key, paste your full CV text, paste your LinkedIn profile text, and select your preferred Gemini model. Click **Save Settings**.

6. Run your first analysis

   Navigate to any job posting page. Click the extension icon and click **Analyze Fitness**.

---

## Permissions Justification

| Permission | Reason |
|---|---|
| `storage` | Persist API key, CV, LinkedIn profile, model preference, and job history in `chrome.storage.local` |
| `activeTab` | Read the DOM of the currently focused tab when the user explicitly invokes the extension |
| `scripting` | Inject `grabPageText()` into the active tab via `chrome.scripting.executeScript` |

No host permissions are declared. The extension cannot access any page the user has not explicitly invoked it on.

---

## Project Structure

```
job-fitness-extension/
├── manifest.json              # MV3 manifest — permissions, service worker declaration, popup
├── background.js              # Service worker: Gemini API client, JSON schema, prompt engine
├── options/
│   ├── options.html           # Settings UI — API key, CV, LinkedIn profile, model selector
│   └── options.js             # Storage read/write for all settings fields
├── popup/
│   ├── popup.html             # Main extension UI — capture preview, results, history table
│   └── popup.js               # UI logic — rendering, analysis trigger, history, CSV export
└── icons/                     # Extension icons
```

---

## License

MIT
