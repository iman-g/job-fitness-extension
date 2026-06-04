const SNIPPET_LENGTH = 400;

const snippetEl    = document.getElementById('snippet');
const badgeEl      = document.getElementById('source-badge');
const charCountEl  = document.getElementById('char-count');
const analyzeBtn   = document.getElementById('analyze-btn');
const resultsEl    = document.getElementById('results');
const scoreBadgeEl = document.getElementById('score-badge');
const fitListEl    = document.getElementById('fit-reasons');
const gapListEl    = document.getElementById('gap-reasons');
const coverTextEl      = document.getElementById('cover-letter-text');
const copyBtn          = document.getElementById('copy-btn');
const draftDetails     = document.getElementById('draft-notes-details');
const draftAssumptions = document.getElementById('draft-assumptions');
const draftVague       = document.getElementById('draft-vague');
const draftWeakest     = document.getElementById('draft-weakest');
const draftImprovement = document.getElementById('draft-improvement');

let capturedText = '';
let activeTab = null;

// ── Page capture ─────────────────────────────────────────────────────────────

function grabPageText() {
  const selection = window.getSelection().toString().trim();
  return selection
    ? { text: selection, source: 'selection' }
    : { text: document.body.innerText.trim(), source: 'page' };
}

function renderCapture({ text, source }) {
  capturedText = text;
  badgeEl.className = `badge badge-${source}`;
  badgeEl.textContent = source === 'selection' ? 'Selected Text' : 'Full Page';
  charCountEl.textContent = `${text.length.toLocaleString()} chars`;
  const preview = text.slice(0, SNIPPET_LENGTH);
  snippetEl.textContent = text.length > SNIPPET_LENGTH ? preview + '…' : preview;
  snippetEl.className = 'snippet';
  analyzeBtn.disabled = false;
}

function renderCaptureError(message) {
  badgeEl.className = 'badge badge-error';
  badgeEl.textContent = 'Error';
  charCountEl.textContent = '';
  snippetEl.textContent = message;
  snippetEl.className = 'snippet is-error';
  analyzeBtn.disabled = true;
}

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  activeTab = tab;
  if (!tab?.id) {
    renderCaptureError('Could not access the active tab.');
    return;
  }
  if (!tab.url || /^(chrome|edge|about|data):/.test(tab.url)) {
    renderCaptureError('Cannot read content on this type of page.');
    return;
  }
  chrome.scripting.executeScript(
    { target: { tabId: tab.id }, func: grabPageText },
    (results) => {
      if (chrome.runtime.lastError || !results?.[0]?.result) {
        renderCaptureError('Could not capture page text. Try reloading the page.');
        return;
      }
      renderCapture(results[0].result);
    }
  );
});

// ── Analysis error banner ─────────────────────────────────────────────────────

const analysisErrorEl = document.getElementById('analysis-error');

function renderAnalysisError(message) {
  analysisErrorEl.textContent = message;
  analysisErrorEl.classList.add('visible');
}

function clearAnalysisError() {
  analysisErrorEl.textContent = '';
  analysisErrorEl.classList.remove('visible');
}

// ── Results rendering ─────────────────────────────────────────────────────────

function scoreClass(pct) {
  if (pct > 75) return 'score-green';
  if (pct >= 50) return 'score-orange';
  return 'score-red';
}

function renderDraftNotes({ assumptions_made, vague_areas, weakest_sentence_rationale, improvement_suggestion }) {
  function fillList(el, items) {
    el.innerHTML = '';
    (items || []).forEach((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      el.appendChild(li);
    });
  }
  fillList(draftAssumptions, assumptions_made);
  fillList(draftVague, vague_areas);
  draftWeakest.textContent     = weakest_sentence_rationale || '';
  draftImprovement.textContent = improvement_suggestion || '';
  draftDetails.removeAttribute('open');
}

function renderResults({ fitness_percentage, fit_reasons, gap_reasons, cover_letter, draft_notes }) {
  // Score badge
  scoreBadgeEl.textContent = `${fitness_percentage}%`;
  scoreBadgeEl.className = `score-value ${scoreClass(fitness_percentage)}`;

  // Bullet lists
  function populateList(el, items) {
    el.innerHTML = '';
    items.forEach((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      el.appendChild(li);
    });
  }
  populateList(fitListEl, fit_reasons);
  populateList(gapListEl, gap_reasons);

  // Cover letter
  coverTextEl.value = cover_letter;

  // Draft notes
  if (draft_notes) renderDraftNotes(draft_notes);

  resultsEl.classList.add('visible');
  resultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ── Analyze button ────────────────────────────────────────────────────────────

analyzeBtn.addEventListener('click', () => {
  // Show spinner inside button
  analyzeBtn.disabled = true;
  analyzeBtn.innerHTML = '<div class="spinner"></div> Analyzing…';

  // Hide any previous results and errors while re-analyzing
  resultsEl.classList.remove('visible');
  draftDetails.removeAttribute('open');
  clearAnalysisError();

  chrome.runtime.sendMessage(
    { type: 'ANALYZE', jobText: capturedText, tabTitle: activeTab?.title || '', tabUrl: activeTab?.url || '' },
    (response) => {
    // Restore button
    analyzeBtn.disabled = false;
    analyzeBtn.innerHTML = 'Analyze Fitness';

    if (chrome.runtime.lastError || !response) {
      renderAnalysisError('Background script unreachable. Try reloading the extension.');
      return;
    }
    if (!response.ok) {
      renderAnalysisError(response.error);
      return;
    }
    renderResults(response.result);
    loadHistory();
  });
});

// ── Copy cover letter ─────────────────────────────────────────────────────────

copyBtn.addEventListener('click', () => {
  if (!coverTextEl.value) return;
  navigator.clipboard.writeText(coverTextEl.value).then(() => {
    copyBtn.textContent = 'Copied!';
    copyBtn.classList.add('copied');
    setTimeout(() => {
      copyBtn.textContent = 'Copy';
      copyBtn.classList.remove('copied');
    }, 2000);
  });
});

// ── Settings link ─────────────────────────────────────────────────────────────

document.getElementById('open-settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// ── Application History ───────────────────────────────────────────────────────

const historyTbodyEl = document.getElementById('history-tbody');
const exportCsvBtn   = document.getElementById('export-csv-btn');

function loadHistory() {
  chrome.storage.local.get('jobHistory', ({ jobHistory = [] }) => {
    historyTbodyEl.innerHTML = '';
    if (jobHistory.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'history-empty';
      td.textContent = 'No history yet.';
      tr.appendChild(td);
      historyTbodyEl.appendChild(tr);
      return;
    }
    [...jobHistory].reverse().forEach((entry) => {
      const tr = document.createElement('tr');
      const linkCell = entry.url
        ? `<a href="#" data-url="${entry.url}">View</a>`
        : '—';
      tr.innerHTML = `
        <td>${entry.date}</td>
        <td title="${entry.company || ''}">${entry.company || '—'}</td>
        <td title="${entry.jobTitle || ''}">${entry.jobTitle || '—'}</td>
        <td>${entry.score}%</td>
        <td>${linkCell}</td>
      `;
      historyTbodyEl.appendChild(tr);
    });
  });
}

historyTbodyEl.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-url]');
  if (!a) return;
  e.preventDefault();
  chrome.tabs.create({ url: a.dataset.url });
});

exportCsvBtn.addEventListener('click', () => {
  chrome.storage.local.get('jobHistory', ({ jobHistory = [] }) => {
    if (jobHistory.length === 0) return;
    const header = ['Date', 'Company', 'Job Title', 'Score', 'URL', 'Cover Letter'];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = jobHistory.map((e) =>
      [e.date, e.company, e.jobTitle, e.score, e.url, e.cover_letter].map(escape).join(',')
    );
    const csv  = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'job_applications_log.csv';
    a.click();
    URL.revokeObjectURL(url);
  });
});

loadHistory();
