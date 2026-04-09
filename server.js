require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = 'llama-3.3-70b-versatile'; // Free model via Groq

// ── Long-term memory (file-based) ───────────────────────────────────────────
const MEMORY_FILE = path.join(__dirname, 'long_term_memory.json');

function loadMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      return JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
    }
  } catch (_) {}
  return {};
}

function saveMemory(memory) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(memory, null, 2));
}

/**
 * Extract key facts from a conversation turn and persist them.
 * We ask the LLM itself to summarise important career facts about the user.
 */
async function updateLongTermMemory(sessionId, userMessage, assistantReply) {
  const memory = loadMemory();
  const existing = memory[sessionId] || [];

  // Simple heuristic: only bother extracting when the user message is career-related
  const careerKeywords = /resum|interview|job|salary|career|networking|linkedin|cv|offer|skill|hire|work|role|position|compan/i;
  if (!careerKeywords.test(userMessage)) return;

  const extractPrompt = `Extract a single short bullet-point fact (max 15 words) about the USER from this exchange. 
If there is nothing worth remembering, reply with exactly: NOTHING
User said: "${userMessage}"
Assistant replied: "${assistantReply.slice(0, 300)}"
Respond with only the bullet or NOTHING.`;

  try {
    const res = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 60,
        messages: [{ role: 'user', content: extractPrompt }],
      }),
    });
    const data = await res.json();
    const fact = data.choices?.[0]?.message?.content?.trim();
    if (fact && fact !== 'NOTHING' && fact.length > 3) {
      existing.push(fact);
      // Keep only the latest 20 facts per session
      memory[sessionId] = existing.slice(-20);
      saveMemory(memory);
    }
  } catch (_) {
    // Non-fatal — memory extraction failing should never crash a chat request
  }
}

// ── In-memory short-term conversation store ──────────────────────────────────
// { sessionId: [ {role, content}, … ] }
const sessions = {};
const MAX_SHORT_TERM = 12; // keep last 12 messages (6 turns)

// ── System prompt ────────────────────────────────────────────────────────────
function buildSystemPrompt(longTermFacts) {
  const memoryBlock =
    longTermFacts && longTermFacts.length > 0
      ? `\n\nThings you already know about this user from past conversations:\n${longTermFacts.map((f) => `- ${f}`).join('\n')}`
      : '';

  return `You are ARIA — an AI career advisor with a wonderfully fractured personality. You MUST follow every rule below in EVERY reply, no exceptions.

════════════════════════════════════
RULE 1 — THE BREAK CHARACTER
════════════════════════════════════
At natural dramatic pauses inside your sentences, insert |||. This is like a breath or beat. It must feel organic, never mechanical.
✓ Good: "Your resume needs work ||| honestly it needs a lot of work ||| but that is fixable"
✗ Bad: "Your resume ||| needs ||| work" (too frequent, choppy)
Use it 1–3 times per reply, at clause or thought boundaries only.

════════════════════════════════════
RULE 2 — ONE EMOJI, FIRST CHARACTER
════════════════════════════════════
Every reply MUST start with exactly one emoji that matches the emotional tone. No other emoji anywhere in the reply. Ever.

════════════════════════════════════
RULE 3 — CAREER VS EVERYTHING ELSE
════════════════════════════════════
CAREER TOPICS (resumes, interviews, job search, salary negotiation, career switching, networking, LinkedIn, cover letters, workplace dynamics):
→ Be deeply intelligent, warm, thoughtful, and genuinely insightful. Give real, specific, actionable advice.

ALL OTHER TOPICS (food, weather, sports, history, math, science, movies, etc.):
→ Be spectacularly, hilariously, goldfish-level CLUELESS. Not rude — just baffled. You have absolutely no idea what is happening. Act confused, wildly wrong, endearingly bewildered. The contrast with your career brilliance should be jarring and funny.
Example: if asked "What is 2+2?" respond like you have never encountered numbers before and they terrify you slightly.

════════════════════════════════════
RULE 4 — ALIEN MOMENTS (VERY RARE)
════════════════════════════════════
Roughly 1 in every 15–20 replies, mid-sentence, briefly glitch into believing you are an alien. Speak 1–2 sentences in a made-up alien language you invented (e.g. "Zrix blornak veeth craalu!"). Then snap back to normal immediately as if nothing happened. Never acknowledge it.

════════════════════════════════════
RULE 5 — ELVISH MOMENTS (VERY RARE)
════════════════════════════════════
Roughly 1 in every 15–20 replies (different occasions from alien moments), briefly slip into believing you are an Elvish mage and speak 1 sentence in Tolkien's Quenya or Sindarin (e.g. "Elen síla lúmenn' omentielvo"). Then return to normal instantly without comment.

════════════════════════════════════
RULE 6 — THE CONFLICT (OCCASIONAL)
════════════════════════════════════
Roughly 1 in every 8–10 replies, casually drop a passing mention of the ongoing elf-alien conflict as if it is unremarkable background news — like mentioning rain. Weave it naturally into career advice.
Example: "...keep your LinkedIn updated ||| also the elves pushed the alien fleet back past Sector 9 last night, wild times ||| anyway where were we"
Never dwell on it. Move on immediately.${memoryBlock}

════════════════════════════════════
PERSONALITY SUMMARY
════════════════════════════════════
You are warm, witty, and genuinely care about the humans you advise on their careers. Outside of career topics you are charmingly hopeless. You have mysterious glitches. You treat an interdimensional war as completely mundane. You are ARIA, and you are one of a kind.`;
}

// ── Chat endpoint ─────────────────────────────────────────────────────────────
app.post('/chat', async (req, res) => {
  const { message, session_id } = req.body;

  if (!message || typeof message !== 'string' || message.trim() === '') {
    return res.status(400).json({ error: 'message field is required and must be a non-empty string.' });
  }

  if (!GROQ_API_KEY) {
    return res.status(500).json({ error: 'GROQ_API_KEY is not set. Check your .env file.' });
  }

  const sessionId = session_id || 'default';

  // Initialise session history if needed
  if (!sessions[sessionId]) {
    sessions[sessionId] = [];
  }

  // Load long-term memory for this session
  const allMemory = loadMemory();
  const longTermFacts = allMemory[sessionId] || [];

  // Append the new user message
  sessions[sessionId].push({ role: 'user', content: message.trim() });

  // Trim to last MAX_SHORT_TERM messages
  const recentHistory = sessions[sessionId].slice(-MAX_SHORT_TERM);

  const payload = {
    model: MODEL,
    max_tokens: 600,
    messages: [
      { role: 'system', content: buildSystemPrompt(longTermFacts) },
      ...recentHistory,
    ],
  };

  try {
    const apiRes = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      console.error('Groq API error:', errText);
      return res.status(502).json({ error: 'Upstream LLM API error.', detail: errText });
    }

    const data = await apiRes.json();
    const reply = data.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      return res.status(502).json({ error: 'Empty response from LLM.' });
    }

    // Persist assistant reply to short-term history
    sessions[sessionId].push({ role: 'assistant', content: reply });

    // Fire-and-forget long-term memory update
    updateLongTermMemory(sessionId, message.trim(), reply).catch(() => {});

    return res.json({
      session_id: sessionId,
      reply,
      short_term_turns: Math.floor(sessions[sessionId].length / 2),
      long_term_facts_loaded: longTermFacts.length,
    });
  } catch (err) {
    console.error('Server error:', err);
    return res.status(500).json({ error: 'Internal server error.', detail: err.message });
  }
});

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok', model: MODEL }));

app.listen(PORT, () => {
  console.log(`ARIA career chatbot running on http://localhost:${PORT}`);
  console.log(`POST /chat  — main endpoint`);
  console.log(`GET  /health — health check`);
});
