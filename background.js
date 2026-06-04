const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-3.5-flash';

function geminiEndpoint(model) {
  return `${GEMINI_BASE}/${model || DEFAULT_MODEL}:generateContent`;
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    fitness_percentage: {
      type: 'integer',
      description: 'How well the candidate fits the role, 0–100.',
    },
    fit_reasons: {
      type: 'array',
      items: { type: 'string', description: 'A concise, punchy sentence detailing a specific match or gap.' },
      minItems: 3,
      maxItems: 3,
      description: 'Exactly 3 specific reasons the candidate is a strong fit.',
    },
    gap_reasons: {
      type: 'array',
      items: { type: 'string', description: 'A concise, punchy sentence detailing a specific match or gap.' },
      minItems: 3,
      maxItems: 3,
      description: 'Exactly 3 specific gaps between the candidate and the role.',
    },
    cover_letter: {
      type: 'string',
      description: 'A tailored cover letter for this specific role.',
    },
    draft_notes: {
      type: 'object',
      properties: {
        assumptions_made: {
          type: 'array',
          items: { type: 'string' },
          description: 'List anything inferred or any gap worked around.',
        },
        vague_areas: {
          type: 'array',
          items: { type: 'string' },
          description: 'List where you had to be vague because the CV lacked specifics.',
        },
        weakest_sentence_rationale: {
          type: 'string',
          description: 'Identify the single weakest sentence generated in the cover letter and explain why.',
        },
        improvement_suggestion: {
          type: 'string',
          description: 'One concrete engineering or content suggestion the user could add to their profile to make this letter materially stronger.',
        },
      },
      required: ['assumptions_made', 'vague_areas', 'weakest_sentence_rationale', 'improvement_suggestion'],
    },
  },
  required: ['fitness_percentage', 'fit_reasons', 'gap_reasons', 'cover_letter', 'draft_notes'],
};

function buildPrompt(cvText, linkedinText, jobText) {
  return `You are an expert career advisor. Analyze the fit between the candidate profile below and the job posting, then respond with structured JSON only.

=== CANDIDATE CV ===
${cvText}

=== CANDIDATE LINKEDIN PROFILE ===
${linkedinText}

=== JOB POSTING ===
${jobText}

Instructions:
- fitness_percentage: Identify exactly 10 distinct technical or soft requirements from the job text. Assign 10 points for a perfect match, 5 points for a partial match, and 0 points for a definitive gap. Sum these points to determine the final fitness_percentage. Do not generalize.
- fit_reasons: exactly 3 concrete, specific reasons the candidate matches this role
- gap_reasons: exactly 3 concrete, specific gaps or missing requirements
- cover_letter: Write the cover letter using the instructions below. The cover letter MUST be formatted with clear paragraph breaks. Separate paragraphs with a single newline character (\n), not a double newline. Do not leave completely empty trailing lines between paragraphs.

You are helping me write a cover letter. You are not a "career coach persona", drop the theatrics and focus on accuracy and a human voice.

# ABSOLUTE RULES
1. NEVER invent facts, numbers, metrics, dates, or achievements. Use ONLY what is in the CV. If a claim would be stronger with a number and the CV has none, write the claim WITHOUT a number rather than inventing one.
2. NEVER claim skills, tools, or experience not present in the CV.
3. Do not use em-dashes anywhere. Do not use colons as a structural/dramatic device.
4. If critical information is missing (company facts, hiring manager name), use a clearly bracketed placeholder like [Hiring Manager Name]. Do not fabricate around the gap.

# VOICE
- Write like a competent, professional Scientist, not a salesperson. Confident, plain, specific.
- Vary sentence length deliberately. Mix short punchy sentences with longer ones. Avoid uniform rhythm.
- Avoid these AI patterns: tricolons (lists of three adjectives), "Not only X but also Y", "It's not just X, it's Y", opening with "I am excited/thrilled/passionate", "In today's world", "testament to", "leverage", "spearheaded", "deep dive", "passionate about".

# MARKET / REGISTER
- Target market: Netherlands / EU. Keep the tone restrained and direct. Less hype, more substance. Target 380 to 400 words.

# SALUTATION
- Scan the Job Description text carefully for an explicit company name or a recruiter/hiring manager name.
- If a name is found, open with it directly: e.g. "Dear AKD Recruitment Team," or "Dear Ms. Vink,".
- If no name or company can be derived from the text, default strictly to: Dear Hiring Team,
- The salutation must always be the very first line of the letter, followed by a blank line before the opening paragraph.

# WORK AUTHORIZATION
- I do NOT need visa sponsorship. I hold a partner/partnership visa with full, unrestricted working rights in the Netherlands.
- State this ONCE, cleanly and unambiguously, in a single plain sentence near the close. Do not make it sound apologetic.

# CONTENT REQUIREMENTS
- Open with the specific role and ONE concrete, non-generic reason this company or team is relevant based on the Job Description.
- Identify the 1 or 2 most important requirements in the Job Description, then map each to a SPECIFIC, real thing from my CV/profile. Show evidence, not adjectives.
- Connect my actual background to what the role involves. Keep it factual.
- Close with a low-key, confident call to a conversation. No "I would be thrilled".
- The close must be written exactly as follows, separated by a single newline: Sincerely,\nIman Ghotbi. Ensure there is no blank line or extra whitespace between Sincerely, and Iman Ghotbi.

# STRUCTURE
Do not follow a rigid template. 4 to 5 paragraphs. The opening must not be formulaic and should bring first impression. Let the strongest match drive the structure.`;
}

async function analyzeJobFitness(jobText) {
  // Pull all three values in one storage read
  const { geminiApiKey, cvText, linkedinText, geminiModel } = await chrome.storage.local.get([
    'geminiApiKey',
    'cvText',
    'linkedinText',
    'geminiModel',
  ]);

  if (!geminiApiKey) throw new Error('No Gemini API key found. Please add it in Settings.');
  if (!cvText)       throw new Error('No CV text found. Please add it in Settings.');
  if (!linkedinText) throw new Error('No LinkedIn profile text found. Please add it in Settings.');

  const body = {
    contents: [
      { parts: [{ text: buildPrompt(cvText, linkedinText, jobText) }] },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  };

  const response = await fetch(`${geminiEndpoint(geminiModel)}?key=${geminiApiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const detail = err?.error?.message || '';
    const isBusy =
      response.status === 429 ||
      response.status === 503 ||
      /high.?demand|overloaded|resource.?exhausted|quota/i.test(detail);
    if (isBusy) {
      throw new Error(
        "Google's servers are currently busy. Please wait a few seconds and try clicking Analyze again."
      );
    }
    throw new Error(`Gemini API error: ${detail || `HTTP ${response.status}`}`);
  }

  const data = await response.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error('Empty response from Gemini API.');

  return JSON.parse(raw);
}

async function appendHistory(result, tabTitle, tabUrl) {
  const { jobHistory = [] } = await chrome.storage.local.get('jobHistory');
  const parts = (tabTitle || '').split(/\s[-–|]\s/);
  const jobTitle = parts[0]?.trim() || tabTitle || '';
  const company  = parts[1]?.trim() || '';
  jobHistory.push({
    date:        new Date().toLocaleDateString(),
    company,
    jobTitle,
    score:       result.fitness_percentage,
    url:         tabUrl || '',
    cover_letter: result.cover_letter || '',
  });
  await chrome.storage.local.set({ jobHistory });
}

// Keep the message channel open by returning true, then resolve asynchronously
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'ANALYZE') return false;

  (async () => {
    try {
      const result = await analyzeJobFitness(message.jobText);
      await appendHistory(result, message.tabTitle, message.tabUrl);
      sendResponse({ ok: true, result });
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();

  return true; // signals Chrome that sendResponse will be called asynchronously
});
