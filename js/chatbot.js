// IronLog RAG (Retrieval-Augmented Generation) AI Chatbot & Semantic Similarity Cache
// Offline-first, strictly scoped to IronLog and hypertrophy gym training.

import { 
  DEFAULT_EXERCISES, 
  MUSCLE_GROUPS, 
  GOLDEN_RATIOS, 
  getMuscleRecovery
} from './exercises.js';
import { getTrainingSchedule } from './planner.js';

import { 
  getState, 
  getTodayDate, 
  getLatestWeight,
  getLocalAccount,
  formatWeight 
} from './state.js';

import { getClient } from './supabase.js';

import { ICONS } from './icons.js';

const CACHE_STORAGE_KEY = 'il_chatbot_cache_v5';
const HISTORY_STORAGE_KEY = 'il_chatbot_history_v5';
const AI_CONFIG_STORAGE_KEY = 'il_ai_config_v2';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const EMBEDDING_MODELS = { gemini: 'gemini-embedding-001', openai: 'text-embedding-3-small' };
const MAX_CACHE_ENTRIES = 150;
const SIMILARITY_THRESHOLD = 0.70; // 70% similarity threshold for cache hit

// -------------------------------------------------------------
// RAG Knowledge Base Corpus
// -------------------------------------------------------------
export const IRONLOG_RAG_CORPUS = [
  {
    id: 'progressive_overload',
    title: 'Progressive Overload & Double Progression Algorithm',
    category: 'training',
    keywords: ['progressive', 'overload', 'progression', 'suggest', 'weight', 'increase', 'reps', 'sets', 'algorithm'],
    content: `Use double progression by adding reps at your current weight, then increasing the load once your sets reliably reach the top of the rep range with good form.
• IronLog pre-fills the last logged weight for an exercise. Adjust it when you’re ready to progress.
• If you haven’t logged the exercise before, IronLog estimates a starting weight using your bodyweight and the exercise’s multiplier.
• The Today tab shows target sets and a rep range. You can record additional sets when needed.`
  },
  {
    id: 'golden_era_ratios',
    title: 'Golden-Era Aesthetic Proportions & Steve Reeves Grecian Ratios',
    category: 'aesthetic',
    keywords: ['golden', 'era', 'ratio', 'ratios', 'aesthetic', 'steve', 'reeves', 'grecian', 'mccallum', 'proportions', 'waist', 'arm', 'chest', 'v-taper', 'body'],
    content: `The Body tab compares your measurements with classic bodybuilding proportions using height and a ratio for each measurement.
• Record chest, shoulders, bicep, waist, hips, thigh, and calf measurements in the Body tab.
• Open a proportion row to see the measured circumference and the target used in the calculation.
• Priority muscles receive an extra target set when they appear in a workout.`
  },
  {
    id: 'muscle_recovery',
    title: 'Muscle Recovery Tracking & Fatigue Modeling',
    category: 'recovery',
    keywords: ['recovery', 'muscle', 'soreness', 'fatigue', 'score', 'status', 'ready', 'hours', 'body', 'map'],
    content: `IronLog estimates muscle recovery from the elapsed time since your last workout with at least three sets that primarily trained that muscle.
• Recovering: Less than 36 hours.
• Almost ready: 36 to under 56 hours.
• Ready: 56 hours or more, or no qualifying workout in your history.
Open the Progress tab to see the front and back recovery map.`
  },
  {
    id: 'workout_splits',
    title: 'IronLog Plans & Custom Routines',
    category: 'splits',
    keywords: ['workout', 'routine', 'split', 'splits', 'ppl', 'push', 'pull', 'legs', 'upper', 'lower', 'arnold', 'full', 'body', 'schedule'],
    content: `IronLog can plan workouts around your goal, experience, training days, equipment, available time, and exercises you want to leave out.
Open Browse training plans on Today to preview the recommended week and choose Use this plan when you are ready. The fat-loss goal keeps resistance work and may set aside time for optional activity. To follow your own plan, choose Use my own plan and open My routines to build routines or set a repeatable weekly schedule. You can also pick a built-in template for today.`
  },
  {
    id: 'exercise_library',
    title: 'Exercise Library & Muscle Group Targets',
    category: 'exercises',
    keywords: ['exercise', 'exercises', 'library', 'chest', 'back', 'lats', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'abs', 'list'],
    content: `IronLog includes 93 exercises across 11 muscle groups:
• Chest: Flat Dumbbell Bench Press, Incline Barbell Press, Cable Chest Fly, Dips.
• Back / Lats: Barbell Bent-Over Row, Lat Pulldown, Seated Cable Row, Pull-Ups.
• Shoulders: Overhead Barbell Press, Dumbbell Lateral Raise, Cable Face Pull, Rear Delt Fly.
• Biceps & Triceps: Incline Dumbbell Curl, Hammer Curl, Skull Crushers, Cable Rope Pushdown.
• Legs (Quads, Hamstrings, Glutes, Calves): Barbell Back Squat, Romanian Deadlift (RDL), Leg Press, Bulgarian Split Squat, Standing Calf Raise.
• Abs: Hanging Leg Raise, Cable Woodchoppers, Ab Wheel Rollouts.
Users can create unlimited custom exercises via the Exercises tab.`
  },
  {
    id: 'active_workout_logging',
    title: 'Active Workout Logging & Check-In Protocol',
    category: 'logging',
    keywords: ['log', 'logging', 'active', 'session', 'start', 'finish', 'checkin', 'check-in', 'set', 'sets', 'reps', 'weight', 'track'],
    content: `How to log training in IronLog:
1. Open Today and choose Start workout.
2. Enter the weight and reps. For bodyweight exercises with no extra load, enter 0.
3. Choose Log set to save the set and start resting. Pause, adjust, or dismiss the timer as needed.
4. When you’re done, choose Finish Workout. View the result in Progress under Workout History.`
  },
  {
    id: 'rest_timer_chime',
    title: 'Rest Timer, Web Audio Harmonic Chime & Mobile Haptics',
    category: 'timer',
    keywords: ['timer', 'rest', 'chime', 'sound', 'bell', 'audio', 'vibrate', 'vibration', 'haptics', 'pause', 'adjust'],
    content: `IronLog includes an integrated rest timer:
• Choose Log set to start the timer.
• Web Audio Synthesis: Rather than streaming MP3s, IronLog synthesizes a resonant harmonic chime directly via the browser's Web Audio API. Works 100% offline.
• Tactile Haptics: Triggers a double-pulse vibration on supported mobile devices when rest expires.
• Floating Rest Bar: Provides −15s and +30s buttons, pause, and dismiss.
• Duration: Default is 90 seconds, customizable in Settings.`
  },
  {
    id: 'cloud_sync_offline',
    title: 'Offline-First Architecture & Supabase Cloud Sync',
    category: 'sync',
    keywords: ['offline', 'cloud', 'sync', 'supabase', 'backup', 'guest', 'account', 'login', 'signup', 'merge', 'storage'],
    content: `IronLog saves training on your device while you work:
• An account is optional for logging workouts, measurements, and weight.
• When signed in, changes are backed up to Supabase in the background as connectivity allows.
• You can download a JSON backup from Settings at any time.`
  },
  {
    id: 'units_and_settings',
    title: 'Units, Themes & Data Export / Import',
    category: 'settings',
    keywords: ['unit', 'units', 'kg', 'lbs', 'cm', 'inches', 'theme', 'dark', 'light', 'export', 'import', 'csv', 'json', 'backup', 'settings'],
    content: `IronLog settings and data control:
• Units: Switch between Kilograms (kg) and Pounds (lbs), and Centimeters (cm) and Inches (in) in Settings.
• Themes: Dark Theme, Light Theme, and System Automatic.
• Data Portability: Export full JSON backups, import JSON backups, or export a CSV spreadsheet of completed workouts.`
  }
];

// Common conversational filler words and stopwords for token normalization
const STOP_WORDS = new Set([
  'a', 'about', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did',
  'do', 'does', 'for', 'from', 'get', 'give', 'got', 'had', 'has', 'have', 'he',
  'her', 'here', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its',
  'just', 'me', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'out', 'please',
  'she', 'should', 'so', 'some', 'tell', 'than', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'to', 'us', 'was', 'we', 'were',
  'what', 'whats', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
  'you', 'your',
  'app', 'ironlog', 'explain', 'describe', 'show', 'work', 'works', 'working',
  'mean', 'means', 'guide', 'info', 'information', 'details', 'know'
]);

// Explicit out-of-scope triggers
const OFF_TOPIC_TRIGGERS = [
  'president', 'prime minister', 'politics', 'election', 'government',
  'france', 'paris', 'germany', 'capital of', 'weather', 'forecast',
  'recipe', 'bake', 'baking', 'cook', 'cooking', 'pizza', 'cake',
  'python', 'javascript', 'html code', 'css code', 'programming', 'script to',
  'stock price', 'stocks', 'nasdaq', 'bitcoin', 'crypto',
  'movie', 'actor', 'actress', 'song lyrics', 'poem', 'quantum'
];

// Scope domain keywords
const SCOPE_KEYWORDS = [
  'sync', 'cloud', 'supabase', 'backup', 'export', 'import',
  'csv', 'json', 'theme', 'dark', 'light', 'offline', 'guest', 'account', 'login',
  'signup', 'password', 'reset', 'unit', 'units', 'kg', 'lbs', 'cm',
  'setting', 'settings', 'cache',
  'workout', 'routine', 'split', 'ppl', 'push', 'pull', 'legs', 'upper', 'lower',
  'full body', 'arnold', 'bro', 'session', 'schedule', 'rest', 'active', 'checkin',
  'check in', 'start workout', 'finish', 'log', 'logging', 'override', 'swap', 'reorder', 'today',
  'exercise', 'exercises', 'lift', 'lifting', 'set', 'sets', 'rep', 'reps', 'weight',
  'weights', 'rpe', '1rm', 'pr', 'overload', 'progressive', 'progression', 'volume',
  'intensity', 'frequency', 'dumbbell', 'barbell', 'cable', 'machine', 'smith', 'bench',
  'squat', 'deadlift', 'press', 'row', 'curl', 'extension', 'pulldown', 'chinup', 'pullup',
  'dip', 'raise', 'lunge', 'shrug', 'crunch', 'fly', 'pushdown', 'form', 'technique',
  'muscle', 'muscles', 'chest', 'pec', 'pecs', 'back', 'lat', 'lats', 'shoulder', 'shoulders',
  'delt', 'delts', 'deltoid', 'bicep', 'biceps', 'tricep', 'triceps', 'quad', 'quads',
  'quadriceps', 'hamstring', 'hamstrings', 'glute', 'glutes', 'calf', 'calves', 'abs',
  'core', 'traps', 'forearm', 'forearms', 'neck', 'anatomy',
  'hypertrophy', 'growth', 'recovery', 'fatigue', 'soreness', 'score', 'aesthetic',
  'golden', 'ratio', 'ratios', 'proportions', 'grecian', 'steve', 'reeves', 'measurement',
  'measurements', 'tape', 'waist', 'arm', 'thigh', 'wrist', 'knee', 'bodyweight', 'fat',
  'bulk', 'cut', 'recomposition', 'timer', 'chime', 'bell', 'vibration', 'haptic',
  'rag', 'ai', 'coach', 'assistant'
];

// -------------------------------------------------------------
// Text Normalization & Keyword Extraction
// -------------------------------------------------------------

export function normalizeQuery(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractKeywords(text) {
  const norm = normalizeQuery(text);
  if (!norm) return [];
  const words = norm.split(' ');
  const tokens = [];

  for (let w of words) {
    if (w.length <= 1) continue;
    if (STOP_WORDS.has(w)) continue;

    let stemmed = w;
    if (stemmed.endsWith('ing') && stemmed.length > 5) stemmed = stemmed.slice(0, -3);
    else if (stemmed.endsWith('ies') && stemmed.length > 4) stemmed = stemmed.slice(0, -3) + 'y';
    else if (stemmed.endsWith('es') && stemmed.length > 4 && stemmed !== 'united') stemmed = stemmed.slice(0, -2);
    else if (stemmed.endsWith('s') && !stemmed.endsWith('ss') && stemmed.length > 3 && stemmed !== 'this') stemmed = stemmed.slice(0, -1);
    else if (stemmed.endsWith('ed') && stemmed.length > 5 && stemmed !== 'united') stemmed = stemmed.slice(0, -2);

    tokens.push(stemmed);
  }

  return Array.from(new Set(tokens));
}

export function getBigrams(text) {
  const norm = normalizeQuery(text).replace(/\s+/g, '');
  const bigrams = new Set();
  for (let i = 0; i < norm.length - 1; i++) {
    bigrams.add(norm.slice(i, i + 2));
  }
  return bigrams;
}

export function calculateSimilarity(query1, query2, tokens1 = null, tokens2 = null) {
  const norm1 = normalizeQuery(query1);
  const norm2 = normalizeQuery(query2);

  if (norm1 === norm2) return 1.0;
  if (!norm1 || !norm2) return 0.0;

  // Conflicting timeframe check (e.g. today vs tomorrow vs day after tomorrow vs specific weekdays)
  const getTimeTag = (str) => {
    if (str.includes('day after tomorrow') || str.includes('in 2 days')) return 'day_after_tomorrow';
    if (str.includes('tomorrow') || str.includes('tommrow') || str.includes('tmrw') || str.includes('tomorow')) return 'tomorrow';
    if (str.includes('today')) return 'today';
    if (str.includes('yesterday')) return 'yesterday';
    for (const w of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
      if (str.includes(w)) return w;
    }
    return null;
  };

  const isTime1 = getTimeTag(norm1);
  const isTime2 = getTimeTag(norm2);
  if (isTime1 && isTime2 && isTime1 !== isTime2) {
    return 0.1; // Mutually exclusive timeframes
  }

  // Conflicting muscle targets check (e.g. chest vs leg)
  const muscleGroups = ['chest', 'back', 'lat', 'shoulder', 'delt', 'bicep', 'tricep', 'quad', 'hamstring', 'glute', 'calf', 'abs', 'leg', 'legs', 'arm', 'arms'];
  const m1 = muscleGroups.find(m => norm1.includes(m));
  const m2 = muscleGroups.find(m => norm2.includes(m));
  if (m1 && m2 && m1 !== m2) {
    return 0.1; // Mutually exclusive muscle targets
  }

  if (norm1.includes(norm2) || norm2.includes(norm1)) {
    const minLen = Math.min(norm1.length, norm2.length);
    const maxLen = Math.max(norm1.length, norm2.length);
    if (minLen / maxLen >= 0.70) return 0.90;
  }

  const t1 = tokens1 || extractKeywords(query1);
  const t2 = tokens2 || extractKeywords(query2);

  if (t1.length === 0 || t2.length === 0) return 0.0;

  const s1 = new Set(t1);
  const s2 = new Set(t2);
  let intersection = 0;
  for (const item of s1) {
    if (s2.has(item)) intersection++;
  }

  const union = new Set([...t1, ...t2]).size;
  const jaccard = union > 0 ? intersection / union : 0;
  const minTokenLen = Math.min(s1.size, s2.size);
  const overlap = minTokenLen > 0 ? intersection / minTokenLen : 0;

  // Only allow overlap bonus if 2 or more distinct keywords match
  const multiTokenOverlap = intersection >= 2 ? (overlap * 0.7 + jaccard * 0.3) : jaccard;

  if (overlap === 1.0 && intersection >= 2) {
    return Math.max(0.85, 0.5 * jaccard + 0.5 * overlap);
  }

  const bg1 = getBigrams(norm1);
  const bg2 = getBigrams(norm2);
  let dice = 0;
  if (bg1.size > 0 && bg2.size > 0) {
    let matches = 0;
    for (const bg of bg1) {
      if (bg2.has(bg)) matches++;
    }
    dice = (2 * matches) / (bg1.size + bg2.size);
  }

  const lev = calculateLevenshteinRatio(norm1, norm2);

  return Math.max(
    multiTokenOverlap,
    jaccard * 0.6 + dice * 0.4,
    dice * 0.8 + lev * 0.2,
    lev
  );
}

function calculateLevenshteinRatio(s1, s2) {
  if (s1 === s2) return 1.0;
  const l1 = s1.length;
  const l2 = s2.length;
  if (l1 === 0 || l2 === 0) return 0.0;

  const maxLen = Math.max(l1, l2);
  const track = Array(l2 + 1).fill(null).map(() => Array(l1 + 1).fill(null));
  for (let i = 0; i <= l1; i += 1) track[0][i] = i;
  for (let j = 0; j <= l2; j += 1) track[j][0] = j;

  for (let j = 1; j <= l2; j += 1) {
    for (let i = 1; i <= l1; i += 1) {
      const indicator = s1[i - 1] === s2[j - 1] ? 0 : 1;
      track[j][i] = Math.min(
        track[j][i - 1] + 1,
        track[j - 1][i] + 1,
        track[j - 1][i - 1] + indicator
      );
    }
  }

  const distance = track[l2][l1];
  return Math.max(0, 1 - distance / maxLen);
}

export function isQueryInScope(query) {
  if (!query || typeof query !== 'string') return false;
  const norm = normalizeQuery(query);
  if (!norm) return false;

  // 1. Check explicit off-topic triggers
  for (const trigger of OFF_TOPIC_TRIGGERS) {
    if (norm.includes(trigger)) {
      const anchors = ['workout', 'hypertrophy', 'exercise', 'lifting', 'muscle', 'sets', 'reps', 'ironlog', 'rag'];
      if (!anchors.some(a => norm.includes(a))) {
        return false;
      }
    }
  }

  // 2. Greetings
  const greetings = ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening', 'who are you', 'help', 'what can you do'];
  if (greetings.some(g => norm === g || norm.startsWith(g + ' ') || norm.endsWith(' ' + g))) {
    return true;
  }

  // 3. Check explicit scope keywords with word boundaries
  for (const kw of SCOPE_KEYWORDS) {
    const regex = new RegExp(`\\b${kw.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i');
    if (regex.test(norm)) {
      return true;
    }
  }

  // 4. Check token matches
  const tokens = extractKeywords(query);
  const scopeSet = new Set(SCOPE_KEYWORDS);
  if (tokens.some(t => scopeSet.has(t))) {
    return true;
  }

  return false;
}

// -------------------------------------------------------------
// RAG Retrieval Engine (BM25 + TF-IDF Vector Ranking)
// -------------------------------------------------------------

/**
 * Retrieve the most relevant knowledge base chunks for a query
 */
export function retrieveRagChunks(query, topK = 3) {
  const qTokens = extractKeywords(query);
  if (qTokens.length === 0) {
    return IRONLOG_RAG_CORPUS.slice(0, topK);
  }

  const scoredChunks = IRONLOG_RAG_CORPUS.map(chunk => {
    let score = 0;
    const chunkTokens = extractKeywords(chunk.title + ' ' + chunk.content);
    const chunkTokenSet = new Set(chunkTokens);
    const keywordSet = new Set(chunk.keywords || []);

    for (const qt of qTokens) {
      // Direct keyword tag match (high weight)
      if (keywordSet.has(qt)) score += 4.0;
      // Title or content token match
      if (chunkTokenSet.has(qt)) score += 2.0;
    }

    // Substring match in title
    const normTitle = normalizeQuery(chunk.title);
    for (const qt of qTokens) {
      if (normTitle.includes(qt)) score += 3.0;
    }

    return { chunk, score };
  });

  scoredChunks.sort((a, b) => b.score - a.score);

  // Return topK chunks with non-zero scores, or first topK if none scored
  const positive = scoredChunks.filter(s => s.score > 0);
  if (positive.length > 0) {
    return positive.slice(0, topK).map(s => s.chunk);
  }
  return IRONLOG_RAG_CORPUS.slice(0, topK);
}

// -------------------------------------------------------------
// Supabase pgvector Semantic Search & Embeddings
// -------------------------------------------------------------

/**
 * Generate embedding vector using Gemini (Free) or OpenAI
 */
export async function generateEmbedding(text, apiKey, provider = 'gemini') {
  if (!text || !apiKey) return null;

  try {
    if (provider === 'gemini') {
      const model = EMBEDDING_MODELS.gemini;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`;
      const payload = {
        model: `models/${model}`,
        outputDimensionality: 768,
        content: { parts: [{ text: text.slice(0, 2000) }] }
      };

      const res = await fetch(url, {
        signal: AbortSignal.timeout?.(8000),
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        body: JSON.stringify(payload)
      });

      if (!res.ok) return null;
      const data = await res.json();
      return data.embedding?.values || null;
    }

    if (provider === 'openai') {
      const url = 'https://api.openai.com/v1/embeddings';
      const payload = {
        model: EMBEDDING_MODELS.openai,
        input: text.slice(0, 2000),
        dimensions: 768
      };

      const res = await fetch(url, {
        signal: AbortSignal.timeout?.(8000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) return null;
      const data = await res.json();
      return data.data?.[0]?.embedding || null;
    }
  } catch (err) {
    console.warn('Embedding API error:', err.message);
  }

  return null;
}

/**
 * Query Supabase pgvector match_ironlog_documents RPC
 */
export async function searchSupabasePgVector(query, apiKey, provider = 'gemini', topK = 3) {
  try {
    const client = getClient();
    if (!client || !EMBEDDING_MODELS[provider]) return null;

    const queryEmbedding = await generateEmbedding(query, apiKey, provider);
    if (!queryEmbedding) return null;

    const { data, error } = await client.rpc('match_ironlog_documents', {
      query_embedding: queryEmbedding,
      query_model: EMBEDDING_MODELS[provider],
      match_threshold: 0.35,
      match_count: topK
    });

    if (error || !Array.isArray(data) || data.length === 0) {
      return null;
    }

    return data.map(row => ({
      id: row.id,
      title: row.title,
      category: row.category,
      content: row.content,
      similarity: row.similarity
    }));
  } catch (err) {
    console.warn('Supabase pgvector query bypassed:', err.message);
    return null;
  }
}

/**
 * Hybrid RAG Retrieval: Supabase pgvector when online, Local BM25 fallback when offline
 */
export async function retrieveHybridChunks(query, apiKey = '', provider = 'gemini', topK = 3) {
  if (apiKey && typeof navigator !== 'undefined' && navigator.onLine) {
    const vectorChunks = await searchSupabasePgVector(query, apiKey, provider, topK);
    if (vectorChunks && vectorChunks.length > 0) {
      return { chunks: vectorChunks, source: 'supabase-pgvector' };
    }
  }

  // Local in-memory BM25 retrieval
  return { chunks: retrieveRagChunks(query, topK), source: 'local-bm25' };
}

/**
 * Sync & embed the local corpus chunks into Supabase ironlog_rag_documents table
 */
export async function syncCorpusToSupabase(apiKey, provider = 'gemini', onProgress = null) {
  const client = getClient();
  if (!client) throw new Error('Supabase is not configured.');
  if (!apiKey) throw new Error('API key is required to generate vector embeddings.');

  if (!isCorpusAdmin()) throw new Error('Corpus updates require the Supabase admin role.');
  const model = EMBEDDING_MODELS[provider];
  if (!model) throw new Error('Choose Gemini or OpenAI to generate embeddings.');
  let synced = 0;
  for (const [index, chunk] of IRONLOG_RAG_CORPUS.entries()) {
    onProgress?.(index + 1, IRONLOG_RAG_CORPUS.length, chunk.title);
    const embedding = await generateEmbedding(`${chunk.title}\n${chunk.content}`, apiKey, provider);
    if (!embedding || embedding.length !== 768) throw new Error('Could not generate a 768-dimensional embedding.');
    const { error } = await client.from('ironlog_rag_documents').upsert({
      id: chunk.id,
      title: chunk.title,
      category: chunk.category,
      content: chunk.content,
      embedding,
      embedding_model: model,
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) throw new Error(error.message);
    synced++;
  }
  return { total: IRONLOG_RAG_CORPUS.length, synced };
}

function dateWithOffset(date, days) {
  const changed = new Date(date);
  changed.setDate(changed.getDate() + days);
  return changed;
}

/**
 * Build live user state context for RAG prompt augmentation
 */
export function buildLiveUserContext() {
  const state = getState();
  const todayStr = getTodayDate();
  const unit = state.wu || 'kg';
  const lenUnit = state.u || 'cm';
  const latestWeight = getLatestWeight();

  const now = new Date();
  const dayAfterTomorrowDate = dateWithOffset(now, 2);
  const getPlan = date => {
    const plan = getTrainingSchedule(state, date);
    const unassigned = state.plan?.source === 'own' && !(state.ov?.d === getTodayDate(date) && state.ov?.i === -1);
    return [plan?.[0] || (unassigned ? 'No workout scheduled' : 'Rest Day'),
      (plan?.[1] || []).map(id => state.customExercises[id]?.name || DEFAULT_EXERCISES[id]?.name || id)];
  };
  const [todaySplitName, todayExercises] = getPlan(now);
  const [tomorrowSplitName, tomorrowExercises] = getPlan(dateWithOffset(now, 1));
  const [dayAfterTomorrowSplitName, dayAfterTomorrowExercises] = getPlan(dayAfterTomorrowDate);

  const activeStatus = state.a 
    ? `Active Workout in progress: ${state.a.n || 'Training'} (Started ${new Date(state.a.start).toLocaleTimeString()})`
    : 'No active workout currently running.';

  const profileInfo = state.p ? `
- User Profile: Gender: ${state.p.g === 'm' ? 'Male' : state.p.g === 'f' ? 'Female' : 'Other'}, Age: ${state.p.a}, Height: ${state.p.h} cm, Target Weight: ${state.p.w} kg, Goal: ${state.p.o}, Experience: ${state.p.l === 'a' ? 'Advanced' : state.p.l === 'i' ? 'Intermediate' : 'Beginner'}
- Priority Muscles: ${(state.p.pri || []).join(', ') || 'Standard balance'}
` : '- User Profile: Not yet completed.';

  return `
[LIVE USER APPLICATION STATE]
- Today's Date: ${todayStr}
- Today's Scheduled Split: ${todaySplitName}
- Today's Movements: ${todayExercises.join(', ') || 'None scheduled'}
- Tomorrow's Scheduled Split: ${tomorrowSplitName}
- Tomorrow's Movements: ${tomorrowExercises.join(', ') || 'None scheduled'}
- Day After Tomorrow (${dayAfterTomorrowDate.toLocaleDateString(undefined, { weekday: 'long' })}): ${dayAfterTomorrowSplitName} (${dayAfterTomorrowExercises.join(', ') || 'None scheduled'})
- Active Session: ${activeStatus}
- Latest Logged Body Weight: ${formatWeight(latestWeight, unit)} ${unit}
- Length Unit: ${lenUnit}
${profileInfo}
`.trim();
}

/**
 * Build complete RAG augmented prompt for LLM execution
 */
export function buildRagPrompt(query, retrievedChunks, userContext) {
  const contextText = retrievedChunks.map((c, i) => `[DOCUMENT ${i + 1}: ${c.title}]\n${c.content}`).join('\n\n');

  return {
    systemPrompt: `You are the IronLog AI Coach, an expert fitness, hypertrophy, and bodybuilding coach integrated directly into the IronLog app.

STRICT INSTRUCTIONS:
1. ONLY answer questions related to IronLog, workouts, gym exercises, progressive overload, recovery, and aesthetic proportions.
2. Ground your answers firmly in the PROVIDED IRONLOG RETRIEVED CONTEXT and LIVE USER STATE. Do not invent app features that are not in the context.
3. If the user asks something unrelated to IronLog or gym training, politely decline and steer them back to training.
4. Keep responses crisp, actionable, inspiring, and formatted in clean GitHub-style Markdown.`,
    userPrompt: `RETRIEVED IRONLOG KNOWLEDGE BASE CONTEXT:
${contextText}

${userContext}

USER QUESTION:
${query}`
  };
}

// -------------------------------------------------------------
// Supabase enforces the same role in its row-level security policy.
function isCorpusAdmin() {
  return typeof window !== 'undefined' && window.IronLog?.getCurrentUser()?.app_metadata?.role === 'admin';
}

function chatStorageKey(key, owner = getLocalAccount()) {
  return `${key}:${owner || 'local'}`;
}

// AI Provider Configuration & Generation Service
// -------------------------------------------------------------

export const DEFAULT_AI_CONFIG = {
  provider: 'gemini', // 'gemini' | 'openai' | 'custom'
  apiKey: '',         // Stored locally in localStorage / browser (never committed)
  model: GEMINI_MODEL,
  customEndpoint: ''
};

export function getAiConfig() {
  try {
    const raw = localStorage.getItem(chatStorageKey(AI_CONFIG_STORAGE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed) {
        return {
          ...DEFAULT_AI_CONFIG,
          ...parsed,
          apiKey: parsed.apiKey || DEFAULT_AI_CONFIG.apiKey
        };
      }
    }
  } catch (e) {}
  return { ...DEFAULT_AI_CONFIG };
}

export function setAiConfig(config) {
  try {
    const current = getAiConfig();
    const updated = { ...current, ...config };
    localStorage.setItem(chatStorageKey(AI_CONFIG_STORAGE_KEY), JSON.stringify(updated));
    return updated;
  } catch (e) {
    console.warn('Failed to save AI config:', e);
    return getAiConfig();
  }
}

/**
 * Call cloud LLM provider with RAG augmented prompt
 */
export async function callCloudLlm(ragPrompt, config) {
  const { provider, apiKey, model, customEndpoint } = config;
  if (!apiKey) {
    throw new Error('No API key configured');
  }

  // 1. Google Gemini API
  if (provider === 'gemini') {
    const targetModel = model || GEMINI_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`;

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: ragPrompt.systemPrompt + '\n\n' + ragPrompt.userPrompt }
          ]
        }
      ],
      generationConfig: { maxOutputTokens: 1600 }
    };

    const res = await fetch(url, {
        signal: AbortSignal.timeout?.(12000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData.error ? errData.error.message : `Gemini HTTP ${res.status}`;
      throw new Error(msg);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join('');
    if (!candidate) throw new Error('No response text returned from Gemini API.');
    return candidate.trim();
  }

  // 2. OpenAI / Compatible endpoint
  if (provider === 'openai' || provider === 'custom') {
    const endpoint = provider === 'custom' ? validateAiEndpoint(customEndpoint) : 'https://api.openai.com/v1/chat/completions';
    const targetModel = model || 'gpt-4o-mini';

    const payload = {
      model: targetModel,
      temperature: 0.3,
      messages: [
        { role: 'system', content: ragPrompt.systemPrompt },
        { role: 'user', content: ragPrompt.userPrompt }
      ]
    };

    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout?.(12000),
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey.trim()}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData.error ? errData.error.message : `OpenAI HTTP ${res.status}`;
      throw new Error(msg);
    }

    const data = await res.json();
    const candidate = data.choices?.[0]?.message?.content;
    if (!candidate) throw new Error('No response text returned from OpenAI API.');
    return candidate.trim();
  }

  throw new Error(`Unsupported AI provider: ${provider}`);
}

function validateAiEndpoint(endpoint) {
  const url = new URL(endpoint);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Use an HTTPS endpoint or an HTTP loopback endpoint.');
  }
  return url.href;
}

/**
 * Dynamically resolves workout schedule queries (today, tomorrow, day after tomorrow, specific weekdays)
 */
export function resolveWorkoutScheduleQuery(query, date = new Date()) {
  const norm = normalizeQuery(query);
  if (!/\b(workouts?|routines?|splits?|schedule|train|exercises?|movements?|plan)\b/.test(norm)) return null;
  const state = getState();
  let target = date;
  let label = 'Today';
  if (/day after tomorrow|in 2 days|2 days from now/.test(norm)) {
    target = dateWithOffset(date, 2);
    label = `The Day After Tomorrow (${target.toLocaleDateString(undefined, { weekday: 'long' })})`;
  } else if (/tomorrow|tommrow|tomorow|tmrw/.test(norm)) {
    target = dateWithOffset(date, 1);
    label = `Tomorrow (${target.toLocaleDateString(undefined, { weekday: 'long' })})`;
  } else if (!/\b(today|current)\b/.test(norm)) {
    const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const weekday = weekdays.findIndex(day => norm.includes(day.toLowerCase()));
    if (weekday < 0) return null;
    target = dateWithOffset(date, (weekday - date.getDay() + 7) % 7);
    label = weekdays[weekday];
  }

  const isToday = getTodayDate(target) === getTodayDate(date);
  const active = isToday ? state.a : null;
  const workout = active?.exerciseIds ? [active.n || 'Workout', active.exerciseIds, active.planDay] : getTrainingSchedule(state, target);
  if (!workout) {
    if (state.plan?.source === 'own' && !(state.ov?.d === getTodayDate(target) && state.ov?.i === -1)) {
      return `**No workout is scheduled for ${label.toLowerCase()}.** Choose a routine on Today or set your weekly schedule in My routines.`;
    }
    return `**${label} is scheduled as a Rest Day.** You can choose a different workout on the Today tab.`;
  }
  const [name, planned, session] = workout;
  const mods = state.x?.d === (active?.d || getTodayDate(target)) ? state.x : null;
  const logged = new Set(active?.sets?.map(set => set.ex));
  const exercises = [...new Set([...planned, ...(mods?.add || []), ...logged])].filter(id => !mods?.rm.includes(id) || logged.has(id));
  const details = exercises.map(id => {
    const name = state.customExercises[id]?.name || DEFAULT_EXERCISES[id]?.name || id;
    const prescription = session?.targets[id];
    if (!prescription) return `• **${name}**`;
    const range = prescription.min === prescription.max ? prescription.min : `${prescription.min}–${prescription.max}`;
    return `• **${name}** · ${prescription.sets} sets of ${range} · ${prescription.rest}s rest`;
  });
  if (session?.activity) details.push(`Optional activity · ${session.activity} minutes`);
  return `**${label}'s Scheduled Routine: ${name}**\n\n${details.join('\n')}`;
}

/**
 * Local RAG Generation Fallback (Executes when offline or without API key)
 */
export function generateLocalRagResponse(query, retrievedChunks) {
  const norm = normalizeQuery(query);
  const liveContext = buildLiveUserContext();

  // Greetings, identity, and capabilities
  const greetings = ['who are you', 'who r u', 'what can you do', 'hi', 'hello', 'hey', 'help', 'what are you', 'introduce yourself'];
  if (greetings.some(g => norm === g || norm.startsWith(g + ' ') || norm.endsWith(' ' + g))) {
    return `👋 **I am the IronLog AI Coach!**

I am your dedicated hypertrophy and workout training companion, grounded directly in the IronLog app and your personal training data.

Here is what I can help you with:
• **Today's Workout**: Check your scheduled split (Push/Pull/Legs, Upper/Lower, Full Body), exercises, target sets, and reps.
• **Progressive Overload**: Learn how IronLog calculates your next weight suggestions (+2.5 kg for compounds, +1 kg for isolations).
• **Golden-Era Proportions**: Explore height-based circumference targets in the Body tab.
• **Muscle Recovery**: See time-based recovery estimates across 11 muscle groups.
• **Rest Timer & Audio**: Web Audio harmonic chime synthesis and mobile haptic vibration.
• **Cloud Sync & Offline**: Supabase backup, pgvector semantic search, and offline logging.

Ask me anything about your workouts, or tap one of the quick inquiry chips!`;
  }

  // Check dynamic schedule query (today, tomorrow, day after tomorrow, specific weekdays)
  const scheduleAnswer = resolveWorkoutScheduleQuery(query);
  if (scheduleAnswer) {
    return scheduleAnswer;
  }

  // Synthesize answer directly from highest-ranking retrieved knowledge chunk
  const primaryChunk = retrievedChunks[0];
  const secondaryChunk = retrievedChunks[1];

  let synthesized = `🧠 **${primaryChunk.title}**\n\n${primaryChunk.content}`;
  if (secondaryChunk && secondaryChunk.id !== primaryChunk.id) {
    synthesized += `\n\n---\n**Related: ${secondaryChunk.title}**\n${secondaryChunk.content.split('\n')[0]}`;
  }

  return synthesized;
}

// -------------------------------------------------------------
// Similarity Cache Storage & Retrieval
// -------------------------------------------------------------

export function getChatCache() {
  try {
    const raw = localStorage.getItem(chatStorageKey(CACHE_STORAGE_KEY));
    if (!raw) return { version: 2, entries: [] };
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.entries) ? parsed : { version: 2, entries: [] };
  } catch (err) {
    return { version: 2, entries: [] };
  }
}

export function saveChatCache(cache) {
  try {
    if (cache.entries.length > MAX_CACHE_ENTRIES) {
      cache.entries.sort((a, b) => (b.lastHitAt || 0) - (a.lastHitAt || 0));
      cache.entries = cache.entries.slice(0, MAX_CACHE_ENTRIES);
    }
    localStorage.setItem(chatStorageKey(CACHE_STORAGE_KEY), JSON.stringify(cache));
  } catch (err) {
    console.warn('Failed to persist chat cache:', err);
  }
}

export function findInCache(query) {
  const normQ = normalizeQuery(query);
  if (!normQ) return null;

  const cache = getChatCache();
  const qTokens = extractKeywords(query);

  let bestMatch = null;
  let highestSimilarity = 0;

  for (const entry of cache.entries) {
    if (entry.normQuery === normQ) {
      entry.hits = (entry.hits || 1) + 1;
      entry.lastHitAt = Date.now();
      saveChatCache(cache);
      return {
        entry,
        similarity: 1.0,
        isExact: true
      };
    }

    const sim = calculateSimilarity(query, entry.originalQuery, qTokens, entry.tokens);
    if (sim > highestSimilarity) {
      highestSimilarity = sim;
      bestMatch = entry;
    }
  }

  if (bestMatch && highestSimilarity >= SIMILARITY_THRESHOLD) {
    bestMatch.hits = (bestMatch.hits || 1) + 1;
    bestMatch.lastHitAt = Date.now();
    saveChatCache(cache);
    return {
      entry: bestMatch,
      similarity: highestSimilarity,
      isExact: false
    };
  }

  return null;
}

export function putInCache(query, response, inScope = true, source = 'rag') {
  const normQ = normalizeQuery(query);
  if (!normQ) return;

  const cache = getChatCache();
  const tokens = extractKeywords(query);

  const existing = cache.entries.find(e => e.normQuery === normQ);
  if (existing) {
    existing.response = response;
    existing.inScope = inScope;
    existing.tokens = tokens;
    existing.source = source;
    existing.lastHitAt = Date.now();
  } else {
    cache.entries.push({
      id: 'cache_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      originalQuery: query.trim(),
      normQuery: normQ,
      tokens,
      response,
      inScope,
      source,
      hits: 1,
      createdAt: Date.now(),
      lastHitAt: Date.now()
    });
  }

  saveChatCache(cache);
}

export function clearChatCache() {
  try {
    localStorage.removeItem(chatStorageKey(CACHE_STORAGE_KEY));
  } catch (e) {}
}

export function getChatCacheStats() {
  const cache = getChatCache();
  let totalHits = 0;
  for (const e of cache.entries) {
    totalHits += (e.hits || 1);
  }
  return {
    totalEntries: cache.entries.length,
    totalHits,
    entries: cache.entries
  };
}

// -------------------------------------------------------------
// Chat History Storage
// -------------------------------------------------------------

export function getChatHistory() {
  try {
    const raw = sessionStorage.getItem(chatStorageKey(HISTORY_STORAGE_KEY));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) {
    return [];
  }
}

export function saveChatHistory(history) {
  try {
    const trimmed = history.slice(-40);
    sessionStorage.setItem(chatStorageKey(HISTORY_STORAGE_KEY), JSON.stringify(trimmed));
  } catch (e) {}
}

export function clearChatHistory() {
  try {
    sessionStorage.removeItem(chatStorageKey(HISTORY_STORAGE_KEY));
  } catch (e) {}
}

export function getOutOfScopeResponse() {
  return `⚠️ **I can only answer questions related to IronLog and your gym training.**

I am your dedicated **IronLog RAG AI Coach**, strictly specialized in:
• Today's workout splits, sets, and reps
• Progressive overload and weight progression
• Golden-Era aesthetic proportions and measurements
• Muscle recovery tracking and anatomical maps
• Rest timer, audio chimes, and haptics
• Supabase cloud sync, offline storage, and app features

*Please ask a question about IronLog or your training!*`;
}

// -------------------------------------------------------------
// Main RAG Pipeline Execution (`askChatbot`)
// -------------------------------------------------------------

export async function askChatbot(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) {
    return {
      response: 'Please enter a question about IronLog or your workout.',
      cached: false,
      hits: 0,
      inScope: true,
      source: 'none'
    };
  }

  // 1. Strict Scope Filter
  const inScope = isQueryInScope(trimmed);
  if (!inScope) {
    const cachedRefusal = findInCache(trimmed);
    if (cachedRefusal && !cachedRefusal.entry.inScope) {
      return {
        response: cachedRefusal.entry.response,
        cached: true,
        hits: cachedRefusal.entry.hits,
        similarity: Math.round(cachedRefusal.similarity * 100),
        inScope: false,
        source: 'cache'
      };
    }

    const refusal = getOutOfScopeResponse();
    putInCache(trimmed, refusal, false, 'refusal');
    return {
      response: refusal,
      cached: false,
      hits: 1,
      inScope: false,
      source: 'refusal'
    };
  }

  // 2. Immediate Identity & Greeting check
  const normQ = normalizeQuery(trimmed);
  const greetings = ['who are you', 'who r u', 'what can you do', 'hi', 'hello', 'hey', 'help', 'what are you', 'introduce yourself'];
  if (greetings.some(g => normQ === g || normQ.startsWith(g + ' ') || normQ.endsWith(' ' + g))) {
    return {
      response: `👋 **I am the IronLog AI Coach!**

I am your dedicated hypertrophy and workout training companion, grounded directly in the IronLog app and your personal training data.

Here is what I can help you with:
• **Today's Workout**: Check your scheduled split (Push/Pull/Legs, Upper/Lower, Full Body), exercises, target sets, and reps.
• **Progressive Overload**: Use your previous logged weight to plan your next set.
• **Golden-Era Proportions**: Explore height-based circumference targets in the Body tab.
• **Muscle Recovery**: See time-based recovery estimates across 11 muscle groups.
• **Rest Timer & Audio**: Web Audio harmonic chime synthesis and mobile haptic vibration.
• **Cloud Sync & Offline**: Supabase backup, pgvector semantic search, and offline logging.

Ask me anything about your training, or tap one of the suggestion chips!`,
      cached: false,
      hits: 1,
      inScope: true,
      source: 'intro'
    };
  }

  const schedule = resolveWorkoutScheduleQuery(trimmed);
  if (schedule) return { response: schedule, cached: false, hits: 1, inScope: true, source: 'schedule' };

  const owner = getLocalAccount();
  const aiConfig = getAiConfig();
  const useCloud = Boolean(aiConfig.apiKey && typeof navigator !== 'undefined' && navigator.onLine);
  const cacheable = !useCloud && !/\b(my|mine|currently|recent|today|tomorrow|this week|this month)\b/i.test(trimmed);
  const cachedResult = cacheable ? findInCache(trimmed) : null;
  if (cachedResult && cachedResult.entry.inScope) {
    return {
      response: cachedResult.entry.response,
      cached: true,
      hits: cachedResult.entry.hits,
      similarity: Math.round(cachedResult.similarity * 100),
      matchedQuery: cachedResult.entry.originalQuery,
      inScope: true,
      source: 'cache'
    };
  }

  // 3. RAG Retrieval Step: Retrieve relevant knowledge chunks (Supabase pgvector or local BM25)
  const retrievalResult = useCloud
    ? await retrieveHybridChunks(trimmed, aiConfig.apiKey, aiConfig.provider, 3)
    : { chunks: retrieveRagChunks(trimmed), source: 'local-bm25' };
  const retrievedChunks = retrievalResult.chunks;
  const userContext = buildLiveUserContext();
  const ragPrompt = buildRagPrompt(trimmed, retrievedChunks, userContext);

  // 4. Generation Step: Cloud LLM or Local RAG Engine
  let generatedResponse = '';
  let source = retrievalResult.source === 'supabase-pgvector' ? 'rag-pgvector' : 'rag-local';

  if (useCloud && owner === getLocalAccount()) {
    try {
      generatedResponse = await callCloudLlm(ragPrompt, aiConfig);
      source = `llm-${aiConfig.provider}+${retrievalResult.source}`;
    } catch (llmErr) {
      console.warn('Cloud LLM call failed, falling back to Local RAG:', llmErr.message);
      generatedResponse = generateLocalRagResponse(trimmed, retrievedChunks);
      source = `rag-fallback+${retrievalResult.source}`;
    }
  } else {
    // Zero-dependency local RAG synthesis
    generatedResponse = generateLocalRagResponse(trimmed, retrievedChunks);
    source = `rag-local+${retrievalResult.source}`;
  }

  // 5. Store in Similarity Cache for instant future retrieval
  if (cacheable && owner === getLocalAccount()) putInCache(trimmed, generatedResponse, true, source);

  return {
    response: generatedResponse,
    cached: false,
    hits: 1,
    inScope: true,
    source,
    retrievedChunks: retrievedChunks.map(c => c.title)
  };
}

// -------------------------------------------------------------
// UI Rendering & Event Controller
// -------------------------------------------------------------

let isChatOpen = false;

export function toggleChat(forceState = null) {
  isChatOpen = forceState !== null ? forceState : !isChatOpen;
  const drawer = document.getElementById('chat-drawer');
  const fab = document.getElementById('chat-fab');

  if (!drawer) return;

  if (isChatOpen) {
    drawer.classList.add('open');
    if (fab) fab.classList.add('active');
    renderMessagesList();
    setTimeout(() => {
      const input = document.getElementById('chat-input-field');
      if (input) input.focus();
    }, 150);
  } else {
    drawer.classList.remove('open');
    if (fab) fab.classList.remove('active');
  }
}

let pendingAnswer = null;

export function refreshChatForAccount() {
  pendingAnswer = null;
  toggleChat(false);
  renderMessagesList();
  updateCacheBadge();
}

export async function sendChatMessage(customText = null) {
  if (pendingAnswer) return;
  const inputEl = document.getElementById('chat-input-field');
  const query = (customText || inputEl?.value || '').trim();
  if (!query) return;
  const answer = Symbol();
  pendingAnswer = answer;
  if (inputEl && !customText) inputEl.value = '';

  const history = getChatHistory();
  history.push({ sender: 'user', text: query, timestamp: Date.now() });
  saveChatHistory(history);
  renderMessagesList();
  scrollChatToBottom();
  showTypingIndicator();

  let result;
  try {
    result = await askChatbot(query);
  } catch (err) {
    result = { response: 'The assistant could not answer that question. Try again.', source: 'error' };
  }
  if (pendingAnswer !== answer) return;
  pendingAnswer = null;
  removeTypingIndicator();

  const botMsg = {
    sender: 'bot',
    text: result.response,
    cached: result.cached,
    hits: result.hits,
    similarity: result.similarity,
    source: result.source,
    inScope: result.inScope,
    timestamp: Date.now()
  };

  history.push(botMsg);
  saveChatHistory(history);
  renderMessagesList();
  scrollChatToBottom();
  updateCacheBadge();
}

function renderMessagesList() {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;

  const history = getChatHistory();
  if (history.length === 0) {
    const aiConfig = getAiConfig();
    const modelBadge = aiConfig.apiKey 
      ? `<span class="chat-guard-pill" style="background:rgba(16,185,129,0.15);color:#10b981">AI Cloud: ${escapeHtml(aiConfig.provider)} (${escapeHtml(aiConfig.model || 'active')})</span>`
      : `<span class="chat-guard-pill" style="background:rgba(228,83,26,0.15);color:var(--ac)">RAG Engine: Local Offline</span>`;

    container.innerHTML = `
      <div class="chat-welcome">
        <div class="chat-welcome-icon">${ICONS.bot || '🤖'}</div>
        <h3>Training assistant</h3>
        <div style="margin-bottom:8px">${modelBadge}</div>
        <p class="mu-sm">Ask about your workout plan, exercise form, or training progress.</p>
        
        <div class="chat-suggestions-title">Quick Inquiries:</div>
        <div class="chat-suggestions-grid">
          <button class="chat-chip" onclick="IronLogChat.askQuick('What is my workout today?')">🏋️ Today's Workout</button>
          <button class="chat-chip" onclick="IronLogChat.askQuick('How does progressive overload work?')">📈 Progressive Overload</button>
          <button class="chat-chip" onclick="IronLogChat.askQuick('Explain Golden Era aesthetic ratios')">🏛️ Golden Ratios</button>
          <button class="chat-chip" onclick="IronLogChat.askQuick('How does muscle recovery tracking work?')">🔋 Muscle Recovery</button>
          <button class="chat-chip" onclick="IronLogChat.askQuick('What are the best chest exercises?')">💪 Chest Exercises</button>
          <button class="chat-chip" onclick="IronLogChat.askQuick('How does cloud sync work?')">☁️ Cloud Sync & Offline</button>
        </div>
      </div>
    `;
    return;
  }

  let html = '';
  for (const msg of history) {
    if (msg.sender === 'user') {
      html += `
        <div class="chat-bubble-row user">
          <div class="chat-bubble user">
            ${escapeHtml(msg.text)}
          </div>
        </div>
      `;
    } else {
      const cacheTag = msg.cached
        ? `<div class="chat-cache-tag" title="Loaded instantly from similarity cache (${msg.hits} total requests)">⚡ Cached (${msg.hits}x)</div>`
        : msg.source && msg.source.startsWith('llm-')
          ? `<div class="chat-cache-tag" style="color:#10b981;background:rgba(16,185,129,0.1)">✨ RAG AI Generation</div>`
          : `<div class="chat-cache-tag" style="color:var(--mu);background:var(--cd-hover)">📖 RAG Retrieved</div>`;

      html += `
        <div class="chat-bubble-row bot">
          <div class="chat-bot-avatar">${ICONS.bot || '🤖'}</div>
          <div class="chat-bubble-wrapper">
            <div class="chat-bubble bot">
              ${formatBotMessage(msg.text)}
            </div>
            ${cacheTag}
          </div>
        </div>
      `;
    }
  }

  container.innerHTML = html;
}

function showTypingIndicator() {
  const container = document.getElementById('chat-messages-container');
  if (!container) return;
  const existing = document.getElementById('chat-typing');
  if (existing) return;

  const typing = document.createElement('div');
  typing.id = 'chat-typing';
  typing.className = 'chat-bubble-row bot';
  typing.innerHTML = `
    <div class="chat-bot-avatar">${ICONS.bot || '🤖'}</div>
    <div class="chat-bubble bot typing-dots">
      <span></span><span></span><span></span>
    </div>
  `;
  container.appendChild(typing);
  scrollChatToBottom();
}

function removeTypingIndicator() {
  const el = document.getElementById('chat-typing');
  if (el) el.remove();
}

function scrollChatToBottom() {
  const container = document.getElementById('chat-messages-container');
  if (container) {
    setTimeout(() => {
      container.scrollTop = container.scrollHeight;
    }, 20);
  }
}

function updateCacheBadge() {
  const badge = document.getElementById('chat-cache-badge');
  if (badge) {
    const stats = getChatCacheStats();
    badge.textContent = `⚡ ${stats.totalEntries} Cached`;
    badge.title = `${stats.totalEntries} queries cached (${stats.totalHits} total hits)`;
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatBotMessage(text) {
  if (!text) return '';
  let formatted = escapeHtml(text);
  formatted = formatted.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  formatted = formatted.replace(/\*(.*?)\*/g, '<em>$1</em>');
  formatted = formatted.replace(/`([^`]+)`/g, '<code class="chat-code">$1</code>');
  formatted = formatted.replace(/\n• /g, '<br>• ');
  formatted = formatted.replace(/\n---/g, '<hr style="border:0;border-top:1px solid var(--bd);margin:8px 0">');
  formatted = formatted.replace(/\n\n/g, '<br><br>');
  formatted = formatted.replace(/\n/g, '<br>');
  return formatted;
}

export function openAiConfigModal() {
  const current = getAiConfig();
  const hasKey = Boolean(current.apiKey);
  const html = `
    <div class="r sb">
      <h2>Assistant settings</h2>
      <button class="icon-btn" aria-label="Close settings" onclick="IronLog.closeModal()">${ICONS.close}</button>
    </div>
    <p class="mu">The assistant works offline by default. If you add an API key, questions and relevant profile and training details are sent to the provider you select.</p>
    <form onsubmit="event.preventDefault(); IronLogChat.saveSettings()">
      <label for="ai_provider">AI provider</label>
      <select id="ai_provider" onchange="IronLogChat.onProviderChange(this.value)">
        <option value="gemini" ${current.provider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
        <option value="openai" ${current.provider === 'openai' ? 'selected' : ''}>OpenAI</option>
        <option value="custom" ${current.provider === 'custom' ? 'selected' : ''}>OpenAI-compatible endpoint</option>
      </select>
      <label for="ai_api_key">Personal API key</label>
      <input id="ai_api_key" type="password" placeholder="${hasKey ? 'Leave blank to keep your key' : 'Optional'}" autocomplete="off">
      <p class="mu-sm">Your key is stored in this browser. Use this option on a device you trust.</p>
      <label for="ai_model">Model name</label>
      <input id="ai_model" value="${escapeHtml(current.model)}">
      <div id="ai_custom_box" ${current.provider === 'custom' ? '' : 'hidden'}>
        <label for="ai_custom_endpoint">Endpoint URL</label>
        <input id="ai_custom_endpoint" type="url" placeholder="https://example.com/v1/chat/completions" value="${escapeHtml(current.customEndpoint)}">
      </div>
      <div class="data-actions" style="margin-top:14px">
        <button type="submit">Save settings</button>
        ${hasKey ? '<button type="button" class="g" onclick="IronLogChat.removeApiKey()">Remove key</button>' : ''}
        ${isCorpusAdmin() ? '<button type="button" class="g" id="btn_sync_pgvector" onclick="IronLogChat.handleSyncCorpus()">Update shared search index</button>' : ''}
      </div>
    </form>
  `;
  window.IronLog.openModal(html);
}

/**
 * Mount the Chatbot FAB and Drawer
 */
export function mountChatWidget() {
  if (document.getElementById('chat-fab')) return;

  const fab = document.createElement('button');
  fab.id = 'chat-fab';
  fab.className = 'chat-fab';
  fab.setAttribute('title', 'IronLog AI Coach (RAG & Similarity Cache)');
  fab.setAttribute('aria-label', 'Open IronLog AI Coach Chat');
  fab.innerHTML = `
    <span class="chat-fab-icon">${ICONS.bot || ICONS.chat || '🤖'}</span>
  `;
  fab.onclick = () => toggleChat();

  const drawer = document.createElement('div');
  drawer.id = 'chat-drawer';
  drawer.className = 'chat-drawer';
  drawer.innerHTML = `
    <div class="chat-header">
      <div class="chat-header-title">
        <span class="chat-avatar-icon">${ICONS.bot || '🤖'}</span>
        <div>
          <div style="font-weight:700;display:flex;align-items:center;gap:6px">
            IronLog AI Coach
            <span class="chat-guard-pill">RAG App Only</span>
          </div>
          <div class="mu-sm" style="font-size:11px">Grounded in IronLog & Hypertrophy</div>
        </div>
      </div>
      <div class="chat-header-actions">
        <span 
          id="chat-cache-badge" 
          class="chat-cache-pill" 
          title="Click to clear cached answers" 
          onclick="IronLogChat.clearCache()"
        >⚡ 0 Cached</span>
        <button class="icon-btn sm" onclick="IronLogChat.openSettings()" title="AI & RAG Model Settings">
          ${ICONS.settings || '⚙️'}
        </button>
        <button class="icon-btn sm" onclick="IronLogChat.clearChat()" title="Clear Chat History">
          ${ICONS.trash || '🗑️'}
        </button>
        <button class="icon-btn sm" onclick="IronLogChat.toggle()" title="Close Assistant">
          ${ICONS.close || '✕'}
        </button>
      </div>
    </div>

    <div id="chat-messages-container" class="chat-messages"></div>

    <div class="chat-input-area">
      <form onsubmit="event.preventDefault(); IronLogChat.send();" style="display:flex;gap:8px;width:100%">
        <input 
          id="chat-input-field" 
          type="text" 
          placeholder="Ask AI Coach about workouts, overload, recovery..." 
          autocomplete="off"
        >
        <button type="submit" class="chat-send-btn" title="Send Question">
          ${ICONS.send || '➤'}
        </button>
      </form>
      <div class="chat-footer-note">
        Strictly answers IronLog & gym questions • RAG Grounded • Cached for instant speed
      </div>
    </div>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(drawer);

  updateCacheBadge();
}

// Global UI bindings
if (typeof window !== 'undefined') {
  window.IronLogChat = {
    toggle: () => toggleChat(),
    send: () => sendChatMessage(),
    askQuick: (q) => sendChatMessage(q),
    openSettings: () => openAiConfigModal(),
    removeApiKey: () => {
      setAiConfig({ apiKey: '' });
      window.IronLog.showToast('API key removed.');
      openAiConfigModal();
    },
    onProviderChange: (provider) => {
      const box = document.getElementById('ai_custom_box');
      const model = document.getElementById('ai_model');
      const key = document.getElementById('ai_api_key');
      box.hidden = provider !== 'custom';
      model.value = provider === 'gemini' ? GEMINI_MODEL : provider === 'openai' ? 'gpt-4o-mini' : '';
      key.placeholder = 'Enter your key for this provider';
    },
    saveSettings: () => {
      const provider = document.getElementById('ai_provider').value;
      const enteredKey = document.getElementById('ai_api_key').value.trim();
      const current = getAiConfig();
      const model = document.getElementById('ai_model').value.trim();
      try {
        const endpoint = provider === 'custom'
          ? validateAiEndpoint(document.getElementById('ai_custom_endpoint').value.trim()) : '';
        const sameProvider = provider === current.provider && (provider !== 'custom' || endpoint === current.customEndpoint);
        setAiConfig({ provider, apiKey: enteredKey || (sameProvider ? current.apiKey : ''), model, customEndpoint: endpoint });
        window.IronLog.closeModal();
        window.IronLog.showToast('Assistant settings saved.');
        renderMessagesList();
      } catch (err) {
        window.IronLog.showToast(err.message || 'Could not save assistant settings.');
      }
    },
    clearChat: () => {
      pendingAnswer = null;
      clearChatHistory();
      renderMessagesList();
    },
    clearCache: () => {
      clearChatCache();
      updateCacheBadge();
      if (window.IronLog && window.IronLog.showToast) {
        window.IronLog.showToast('Assistant cache cleared (0 questions cached).');
      }
    },
    handleSyncCorpus: async () => {
      if (!isCorpusAdmin()) {
        if (window.IronLog && window.IronLog.showToast) {
          window.IronLog.showToast('Admin authorization required.');
        }
        return;
      }
      const enteredKey = ((document.getElementById('ai_api_key') || {}).value || '').trim();
      const config = getAiConfig();
      const provider = document.getElementById('ai_provider').value;
      const apiKey = enteredKey || (provider === config.provider ? config.apiKey : '');
      const btn = document.getElementById('btn_sync_pgvector');

      if (!apiKey) {
        if (window.IronLog && window.IronLog.showToast) {
          window.IronLog.showToast('Please enter an API Key first to generate embeddings.');
        }
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Embedding & Uploading to Supabase...';
      }

      try {
        const res = await syncCorpusToSupabase(apiKey, provider, (curr, total, title) => {
          if (btn) btn.textContent = `Embedding [${curr}/${total}]: ${title.slice(0, 20)}...`;
        });
        if (btn) btn.textContent = `✅ Synced ${res.synced}/${res.total} Chunks to pgvector!`;
        if (window.IronLog && window.IronLog.showToast) {
          window.IronLog.showToast(`Successfully synced ${res.synced} chunks to Supabase pgvector!`);
        }
      } catch (err) {
        if (btn) btn.textContent = '❌ Sync Failed (Run SQL Migration first)';
        if (window.IronLog && window.IronLog.showToast) {
          window.IronLog.showToast(`Sync error: ${err.message}`);
        }
      } finally {
        setTimeout(() => {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '⚡ Sync & Embed Corpus to Supabase pgvector';
          }
        }, 3500);
      }
    },
    getStats: () => getChatCacheStats()
  };
}
