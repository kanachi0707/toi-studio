const STORAGE_KEY = "toi-studio-state-v1";
const PROVIDER_DEFAULTS = {
  ollama: {
    endpoint: "http://localhost:11434/api/chat",
    model: "gemma3:12b"
  },
  openai: {
    endpoint: "https://api.openai.com/v1/responses",
    model: "gpt-5-mini"
  }
};

const DEFAULT_DRAFT = {
  id: "",
  category: "",
  question: "",
  insight1: "",
  insight2: "",
  perspective: "",
  notePrompt: ""
};

const DEFAULT_ANALYSIS = {
  coreTension: "",
  whyNow: "",
  opposingViews: [],
  blindSpot: ""
};

const PROMPT_RULES = [
  "You are the editorial AI for Toi Studio.",
  "Your task is not to summarize an article. Your task is to discover a question worth living with.",
  "Write every output value in Japanese.",
  "Keep the writing short, quiet, and reflective.",
  "Do not explain the article in a didactic voice.",
  "Do not reveal a correct answer.",
  "Make the main question about a tension, tradeoff, or unresolved choice.",
  "Make insight_1 and insight_2 distinct from each other.",
  "Make perspective a short line that shifts the angle rather than concluding the article.",
  "Make note_prompt a short reflection trigger for the final writing field.",
  "Return valid JSON only. Do not use Markdown."
].join(" ");

const elements = {
  provider: document.querySelector("#provider"),
  endpointUrl: document.querySelector("#endpoint-url"),
  apiKey: document.querySelector("#api-key"),
  modelName: document.querySelector("#model-name"),
  articleTitle: document.querySelector("#article-title"),
  articleUrl: document.querySelector("#article-url"),
  articleCategory: document.querySelector("#article-category"),
  tone: document.querySelector("#tone"),
  editorNote: document.querySelector("#editor-note"),
  articleBody: document.querySelector("#article-body"),
  requestState: document.querySelector("#request-state"),
  analysisTension: document.querySelector("#analysis-tension"),
  analysisWhy: document.querySelector("#analysis-why"),
  analysisViews: document.querySelector("#analysis-views"),
  analysisBlind: document.querySelector("#analysis-blind"),
  candidateList: document.querySelector("#candidate-list"),
  draftId: document.querySelector("#draft-id"),
  draftCategory: document.querySelector("#draft-category"),
  draftQuestion: document.querySelector("#draft-question"),
  draftInsight1: document.querySelector("#draft-insight-1"),
  draftInsight2: document.querySelector("#draft-insight-2"),
  draftPerspective: document.querySelector("#draft-perspective"),
  draftNotePrompt: document.querySelector("#draft-note-prompt"),
  jsonPreview: document.querySelector("#json-preview"),
  flowPreview: document.querySelector("#flow-preview"),
  toast: document.querySelector("#toast")
};

let toastTimer = null;
let currentCandidates = [];
let currentAnalysis = { ...DEFAULT_ANALYSIS };
let generating = false;

initialize();

function initialize() {
  const saved = loadState();
  const provider = saved.provider || "ollama";

  elements.provider.value = provider;
  elements.endpointUrl.value = saved.endpoint || PROVIDER_DEFAULTS[provider].endpoint;
  elements.apiKey.value = saved.apiKey || "";
  elements.modelName.value = saved.model || PROVIDER_DEFAULTS[provider].model;
  elements.articleTitle.value = saved.articleTitle || "";
  elements.articleUrl.value = saved.articleUrl || "";
  elements.articleCategory.value = saved.articleCategory || "Society";
  elements.tone.value = saved.tone || "quiet";
  elements.editorNote.value = saved.editorNote || "";
  elements.articleBody.value = saved.articleBody || "";

  applyDraft(saved.draft || DEFAULT_DRAFT);
  currentAnalysis = saved.analysis || { ...DEFAULT_ANALYSIS };
  currentCandidates = saved.candidates || [];

  renderAnalysis();
  renderCandidates();
  renderDraftOutputs();

  [
    elements.apiKey,
    elements.provider,
    elements.endpointUrl,
    elements.modelName,
    elements.articleTitle,
    elements.articleUrl,
    elements.articleCategory,
    elements.tone,
    elements.editorNote,
    elements.articleBody,
    elements.draftId,
    elements.draftCategory,
    elements.draftQuestion,
    elements.draftInsight1,
    elements.draftInsight2,
    elements.draftPerspective,
    elements.draftNotePrompt
  ].forEach((element) => {
    element.addEventListener("input", handleInputChange);
  });

  elements.draftId.addEventListener("input", () => {
    if (elements.draftId.value.trim()) {
      elements.draftId.dataset.userEdited = "true";
    } else {
      delete elements.draftId.dataset.userEdited;
    }
  });

  elements.provider.addEventListener("change", handleProviderChange);
  document.addEventListener("click", handleClick);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (error) {
    return {};
  }
}

function persistState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      apiKey: elements.apiKey.value.trim(),
      provider: elements.provider.value,
      endpoint: elements.endpointUrl.value.trim(),
      model: elements.modelName.value.trim(),
      articleTitle: elements.articleTitle.value.trim(),
      articleUrl: elements.articleUrl.value.trim(),
      articleCategory: elements.articleCategory.value,
      tone: elements.tone.value,
      editorNote: elements.editorNote.value.trim(),
      articleBody: elements.articleBody.value,
      draft: getDraftFromFields(),
      analysis: currentAnalysis,
      candidates: currentCandidates
    })
  );
}

function handleInputChange(event) {
  if (event.target === elements.draftQuestion && !elements.draftId.dataset.userEdited) {
    elements.draftId.value = slugify(elements.draftQuestion.value);
  }

  renderDraftOutputs();
  persistState();
}

function handleClick(event) {
  const button = event.target.closest("button");
  if (!button) {
    return;
  }

  switch (button.dataset.action) {
    case "generate":
      generateDraft();
      break;
    case "copy-json":
    case "copy-snippet":
      copyToClipboard(elements.jsonPreview.textContent, "JSON copied.");
      break;
    case "download-json":
      downloadSnippet();
      break;
    case "save-local":
      persistState();
      showToast("Saved locally.");
      break;
    case "use-candidate":
      applyCandidate(button.dataset.index);
      break;
    default:
      break;
  }
}

async function generateDraft() {
  if (generating) {
    return;
  }

  const apiKey = elements.apiKey.value.trim();
  const provider = elements.provider.value;
  const articleBody = elements.articleBody.value.trim();

  if (provider === "openai" && !apiKey) {
    setRequestState("API key is required", "error");
    showToast("Add an API key first.");
    return;
  }

  if (!articleBody) {
    setRequestState("Article body is required", "error");
    showToast("Paste the article body first.");
    return;
  }

  generating = true;
  setRequestState("Generating...", "working");

  try {
    const result = await requestToiDraft({
      apiKey,
      provider,
      endpoint: elements.endpointUrl.value.trim(),
      model: elements.modelName.value.trim() || PROVIDER_DEFAULTS[provider].model,
      title: elements.articleTitle.value.trim(),
      url: elements.articleUrl.value.trim(),
      category: elements.articleCategory.value,
      tone: elements.tone.value,
      editorNote: elements.editorNote.value.trim(),
      articleBody
    });

    currentAnalysis = result.analysis;
    currentCandidates = result.questionCandidates;

    const selectedQuestion = result.selectedQuestion || result.questionCandidates[0]?.question || "";
    applyDraft({
      id: slugify(selectedQuestion),
      category: result.category || "",
      question: selectedQuestion,
      insight1: result.insight1,
      insight2: result.insight2,
      perspective: result.perspective,
      notePrompt: result.notePrompt
    });

    renderAnalysis();
    renderCandidates();
    renderDraftOutputs();
    persistState();

    setRequestState("Ready", "");
    showToast("Draft generated.");
  } catch (error) {
    setRequestState("Request failed", "error");
    showToast(error.message || "Generation failed.");
  } finally {
    generating = false;
  }
}

async function requestToiDraft({ apiKey, provider, endpoint, model, title, url, category, tone, editorNote, articleBody }) {
  if (provider === "ollama") {
    return requestWithOllama({ endpoint, model, title, url, category, tone, editorNote, articleBody });
  }

  return requestWithOpenAI({ apiKey, endpoint, model, title, url, category, tone, editorNote, articleBody });
}

async function requestWithOpenAI({ apiKey, endpoint, model, title, url, category, tone, editorNote, articleBody }) {
  const response = await fetch(endpoint || PROVIDER_DEFAULTS.openai.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "developer",
          content: [
            {
              type: "input_text",
              text: PROMPT_RULES
            }
          ]
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: buildUserPrompt({ title, url, category, tone, editorNote, articleBody })
            }
          ]
        }
      ]
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || "OpenAI API request failed.");
  }

  const rawText = extractResponseText(data);
  if (!rawText) {
    throw new Error("Could not read the model response.");
  }

  return normalizeResult(parseJsonResponse(rawText));
}

async function requestWithOllama({ endpoint, model, title, url, category, tone, editorNote, articleBody }) {
  const response = await fetch(endpoint || PROVIDER_DEFAULTS.ollama.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      messages: [
        {
          role: "system",
          content: PROMPT_RULES
        },
        {
          role: "user",
          content: buildUserPrompt({ title, url, category, tone, editorNote, articleBody })
        }
      ]
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Ollama request failed.");
  }

  const rawText = data.message?.content?.trim();
  if (!rawText) {
    throw new Error("Could not read the Ollama response.");
  }

  return normalizeResult(parseJsonResponse(rawText));
}

function buildUserPrompt({ title, url, category, tone, editorNote, articleBody }) {
  return [
    "Create a Toi draft from the article below.",
    "Every output value must be in Japanese.",
    "",
    `Article title: ${title || "None"}`,
    `Source URL: ${url || "None"}`,
    `Category hint: ${category || "None"}`,
    `Tone: ${toneLabel(tone)}`,
    `Editor note: ${editorNote || "None"}`,
    "",
    "Required JSON schema:",
    "{",
    '  "analysis": {',
    '    "core_tension": "string",',
    '    "why_now": "string",',
    '    "opposing_views": ["string", "string"],',
    '    "blind_spot": "string"',
    "  },",
    '  "question_candidates": [',
    '    { "question": "string", "angle": "string" },',
    '    { "question": "string", "angle": "string" },',
    '    { "question": "string", "angle": "string" }',
    "  ],",
    '  "selected_question": "string",',
    '  "category": "string",',
    '  "insight_1": "string",',
    '  "insight_2": "string",',
    '  "perspective": "string",',
    '  "note_prompt": "string"',
    "}",
    "",
    "Article body:",
    articleBody
  ].join("\n");
}

function extractResponseText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (!Array.isArray(data.output)) {
    return "";
  }

  const chunks = [];
  data.output.forEach((item) => {
    if (!Array.isArray(item.content)) {
      return;
    }

    item.content.forEach((content) => {
      if (typeof content.text === "string") {
        chunks.push(content.text);
      }
      if (content.type === "output_text" && typeof content.value === "string") {
        chunks.push(content.value);
      }
    });
  });

  return chunks.join("\n").trim();
}

function parseJsonResponse(text) {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const candidate = firstBrace >= 0 && lastBrace >= 0 ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  return JSON.parse(candidate);
}

function normalizeResult(parsed) {
  return {
    analysis: {
      coreTension: parsed.analysis?.core_tension || "",
      whyNow: parsed.analysis?.why_now || "",
      opposingViews: Array.isArray(parsed.analysis?.opposing_views) ? parsed.analysis.opposing_views.slice(0, 2) : [],
      blindSpot: parsed.analysis?.blind_spot || ""
    },
    questionCandidates: Array.isArray(parsed.question_candidates)
      ? parsed.question_candidates.slice(0, 3).map((item) => ({
          question: item.question || "",
          angle: item.angle || ""
        }))
      : [],
    selectedQuestion: parsed.selected_question || "",
    category: parsed.category || "",
    insight1: parsed.insight_1 || "",
    insight2: parsed.insight_2 || "",
    perspective: parsed.perspective || "",
    notePrompt: parsed.note_prompt || ""
  };
}

function renderAnalysis() {
  elements.analysisTension.textContent = currentAnalysis.coreTension || "Not generated yet.";
  elements.analysisWhy.textContent = currentAnalysis.whyNow || "The present urgency of the article appears here.";
  elements.analysisBlind.textContent = currentAnalysis.blindSpot || "The overlooked angle appears here.";
  elements.analysisViews.innerHTML = currentAnalysis.opposingViews.length
    ? currentAnalysis.opposingViews.map((view) => `<li>${escapeHtml(view)}</li>`).join("")
    : "<li>Two opposing views will appear here.</li>";
}

function renderCandidates() {
  if (!currentCandidates.length) {
    elements.candidateList.innerHTML = '<article class="candidate-button"><p class="candidate-angle">No Candidates</p><p class="candidate-question">Question candidates will appear here after generation.</p></article>';
    return;
  }

  const activeQuestion = elements.draftQuestion.value.trim();
  elements.candidateList.innerHTML = currentCandidates
    .map((candidate, index) => {
      const activeClass = candidate.question === activeQuestion ? " is-active" : "";
      return `
        <button class="candidate-button${activeClass}" type="button" data-action="use-candidate" data-index="${index}">
          <p class="candidate-angle">${escapeHtml(candidate.angle || `Candidate ${index + 1}`)}</p>
          <p class="candidate-question">${escapeHtml(candidate.question)}</p>
        </button>
      `;
    })
    .join("");
}

function applyCandidate(index) {
  const candidate = currentCandidates[Number(index)];
  if (!candidate) {
    return;
  }

  elements.draftQuestion.value = candidate.question;
  if (!elements.draftId.dataset.userEdited) {
    elements.draftId.value = slugify(candidate.question);
  }

  renderDraftOutputs();
  persistState();
}

function applyDraft(draft) {
  elements.draftId.value = draft.id || "";
  elements.draftCategory.value = draft.category || "";
  elements.draftQuestion.value = draft.question || "";
  elements.draftInsight1.value = draft.insight1 || "";
  elements.draftInsight2.value = draft.insight2 || "";
  elements.draftPerspective.value = draft.perspective || "";
  elements.draftNotePrompt.value = draft.notePrompt || "";
}

function getDraftFromFields() {
  return {
    id: elements.draftId.value.trim(),
    category: elements.draftCategory.value.trim(),
    question: elements.draftQuestion.value.trim(),
    insight1: elements.draftInsight1.value.trim(),
    insight2: elements.draftInsight2.value.trim(),
    perspective: elements.draftPerspective.value.trim(),
    notePrompt: elements.draftNotePrompt.value.trim()
  };
}

function renderDraftOutputs() {
  const draft = getDraftFromFields();
  const payload = {
    id: draft.id || slugify(draft.question),
    category: draft.category || "",
    question: draft.question,
    materials: [draft.insight1, draft.insight2, draft.perspective],
    reQuestion: draft.question,
    notePrompt: draft.notePrompt
  };

  elements.jsonPreview.textContent = JSON.stringify(payload, null, 2);
  renderPreview(payload);
  renderCandidates();
}

function renderPreview(payload) {
  const screens = [
    { label: "1 Question", copy: payload.question },
    { label: "2 Ask Yourself", copy: payload.question },
    { label: "3 Insight 01", copy: payload.materials[0] },
    { label: "4 Insight 02", copy: payload.materials[1] },
    { label: "5 Perspective", copy: payload.materials[2] },
    { label: "6 Ask Again", copy: payload.question },
    { label: "7 Reflection", copy: payload.question }
  ];

  elements.flowPreview.innerHTML = screens
    .map((screen) => {
      return `
        <article class="preview-card">
          <p class="preview-meta">${escapeHtml(screen.label)}</p>
          <p class="preview-copy">${escapeHtml(screen.copy || "...")}</p>
        </article>
      `;
    })
    .join("");
}

function setRequestState(text, stateClass) {
  elements.requestState.textContent = text;
  elements.requestState.classList.remove("is-working", "is-error");
  if (stateClass === "working") {
    elements.requestState.classList.add("is-working");
  }
  if (stateClass === "error") {
    elements.requestState.classList.add("is-error");
  }
}

function handleProviderChange() {
  const provider = elements.provider.value;
  const defaults = PROVIDER_DEFAULTS[provider];
  elements.endpointUrl.value = defaults.endpoint;
  elements.modelName.value = defaults.model;
  persistState();
}

async function copyToClipboard(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(message);
  } catch (error) {
    showToast("Copy failed.");
  }
}

function downloadSnippet() {
  const blob = new Blob([elements.jsonPreview.textContent], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${elements.draftId.value.trim() || "toi-draft"}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  showToast("JSON downloaded.");
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  toastTimer = setTimeout(() => {
    elements.toast.classList.remove("is-visible");
  }, 2200);
}

function toneLabel(value) {
  switch (value) {
    case "sharp":
      return "sharp";
    case "social":
      return "social";
    case "personal":
      return "personal";
    default:
      return "quiet";
  }
}

function slugify(text) {
  const asciiSlug = text
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 48);

  if (asciiSlug) {
    return asciiSlug;
  }

  return `toi-${hashString(text)}`;
}

function hashString(value) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
