# ARIA — Personality-Driven Career Chatbot

> A Node.js chatbot with a deeply split personality: razor-sharp career intelligence, goldfish-level confusion about everything else, occasional alien glitches, elvish slip-ups, and a breezy awareness of an interdimensional elf-alien war.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Installation](#installation)
3. [Configuration](#configuration)
4. [Running the Server](#running-the-server)
5. [Testing with Postman](#testing-with-postman)
6. [System Prompt Design](#system-prompt-design)
7. [Memory Architecture](#memory-architecture)
8. [Project Structure](#project-structure)

---

## Prerequisites

- **Node.js v18+** (uses the built-in `fetch` API — no node-fetch needed)
- **A free Groq API key** — sign up at [console.groq.com](https://console.groq.com). Groq provides free-tier access to **Llama 3 8B**, the model used here.

---

## Installation

```bash
git clone https://github.com/YOUR_USERNAME/aria-career-chatbot.git
cd aria-career-chatbot
npm install
```

---

## Configuration

Copy the example env file and fill in your key:

```bash
cp .env.example .env
```

Open `.env` and set:

```
GROQ_API_KEY=your_actual_groq_key_here
PORT=3000   # optional, defaults to 3000
```

> ⚠️ Never commit `.env` — it is already in `.gitignore`.

---

## Running the Server

```bash
# Production
npm start

# Development (auto-restarts on file changes, requires nodemon)
npm run dev
```

You should see:

```
ARIA career chatbot running on http://localhost:3000
POST /chat  — main endpoint
GET  /health — health check
```

---

## Testing with Postman

### Endpoint

| Field  | Value                        |
|--------|------------------------------|
| Method | `POST`                       |
| URL    | `http://localhost:3000/chat` |

### Headers

| Key          | Value            |
|--------------|------------------|
| Content-Type | application/json |

### Request Body (JSON)

```json
{
  "message": "How do I negotiate a higher salary?",
  "session_id": "user-alice"
}
```

| Field      | Required | Description                                                                 |
|------------|----------|-----------------------------------------------------------------------------|
| `message`  | ✅ Yes   | The user's message                                                          |
| `session_id` | ❌ No  | Identifies a conversation. Omit to use `"default"`. Use different IDs to maintain separate parallel conversations. |

### Example Response

```json
{
  "session_id": "user-alice",
  "reply": "💪 Salary negotiation is one of the most important skills you can develop ||| and most people leave real money on the table by not doing it at all. First, anchor high — research market rates on Glassdoor, Levels.fyi, or Blind and aim for the 75th percentile ||| also the elves repelled three alien cruisers near the Orion Belt last night, anyway ||| know your walk-away number before the call, and never give a range if you can avoid it.",
  "short_term_turns": 1,
  "long_term_facts_loaded": 0
}
```

### Health Check

```
GET http://localhost:3000/health
```

Returns `{ "status": "ok", "model": "llama3-8b-8192" }`.

### Simulating a Multi-Turn Conversation

Send multiple requests with the **same `session_id`** to see the bot remember context:

**Turn 1**
```json
{ "message": "My name is Alex and I'm a software engineer with 3 years experience.", "session_id": "alex-session" }
```

**Turn 2**
```json
{ "message": "What kind of roles should I be targeting?", "session_id": "alex-session" }
```

ARIA will reference your background from Turn 1 in her Turn 2 answer.

---

## System Prompt Design

The system prompt (`buildSystemPrompt()` in `server.js`) is structured as a numbered, clearly labelled ruleset rather than a prose paragraph. This approach was chosen deliberately:

**Why numbered rules with visual separators?**  
LLMs follow explicit, itemised instructions more reliably than prose instructions buried in flowing text. Each personality trait is isolated in its own clearly labelled block, making it harder for the model to accidentally blend or skip them.

**Why embed frequency guidance in the prompt?**  
Traits like Alien Moments and Elvish Moments are described with approximate ratios (e.g. "1 in every 15–20 replies") rather than vague words like "rarely". This gives the model a concrete mental model of rarity without hardcoding logic in the application layer.

**Why describe the contrast explicitly?**  
Rule 3 (Career vs. Everything Else) includes an example of how the "dumb" mode should feel ("numbers terrify you slightly"). Without an example, models default to mild confusion rather than the comedic goldfish-level cluelessness the assignment calls for.

**Why inject long-term memory into the system prompt?**  
Placing previously extracted facts about the user at the bottom of the system prompt means ARIA treats them as background knowledge she "just knows" — which produces more natural, less robotic references to past context than forcing the bot to quote them back explicitly.

---

## Memory Architecture

ARIA implements **two layers of memory**:

### Layer 1 — Short-Term (In-Process, Per Session)

- Stored in a JavaScript `Map` (`sessions` object) in the running Node process.
- Maintains the last **12 messages** (6 full turns) per `session_id`.
- The full recent history is sent to the LLM on every request so it has conversational context.
- **Limitation:** Cleared when the server restarts. Suitable for a single active conversation.

### Layer 2 — Long-Term (File-Based, Persistent) ✨ Bonus

- Stored in `long_term_memory.json` on disk, keyed by `session_id`.
- After every career-related exchange, a secondary LLM call extracts a **single concise fact** about the user (e.g. _"User is a software engineer targeting senior roles at fintech companies"_).
- Up to **20 facts** are retained per session (oldest drop off when limit is reached).
- On the next request — even after a server restart — these facts are injected into the system prompt so ARIA "remembers" the user's background across sessions.

**Why this approach?**

- It is lightweight (no database dependency) and self-contained.
- Using the LLM itself to extract facts keeps the extraction semantically smart — it ignores small talk and only captures career-relevant user information.
- Injecting facts into the system prompt (rather than the message history) means they feel like ARIA's own knowledge, not a copy-paste of old messages, which produces more natural responses.

---

## Project Structure

```
aria-career-chatbot/
├── server.js               # Main Express server + all logic
├── package.json
├── .env.example            # Template for environment variables
├── .gitignore
├── long_term_memory.json   # Auto-created at runtime (gitignored)
└── README.md
```

---

## Free LLM Used

| Provider | Model          | Why |
|----------|----------------|-----|
| [Groq](https://console.groq.com) | `llama3-8b-8192` | Completely free tier, fast inference, no credit card required for sign-up |
