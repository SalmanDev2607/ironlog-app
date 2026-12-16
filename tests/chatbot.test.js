// Unit Tests for IronLog Chatbot & Smart Similarity Cache

const assert = require('assert');

// Mock localStorage for Node.js test environment
class MockStorage {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return this.store[key] || null;
  }
  setItem(key, value) {
    this.store[key] = String(value);
  }
  removeItem(key) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

global.localStorage = new MockStorage();
global.sessionStorage = new MockStorage();

async function runTests() {
  console.log('🤖 Starting IronLog Chatbot & Similarity Cache Test Suite...\n');
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  async function testAsync(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  // Dynamic import of chatbot module
  const chatbot = await import('../js/chatbot.js');

  // 1. Text Normalization
  test('normalizeQuery cleans punctuation, case, and extra whitespace', () => {
    const raw = '  How DOES... Progressive-Overload, WORK??  ';
    const norm = chatbot.normalizeQuery(raw);
    assert.strictEqual(norm, 'how does progressive overload work');
  });

  // 2. Keyword Extraction
  test('extractKeywords filters stopwords and stems common suffixes', () => {
    const tokens = chatbot.extractKeywords('What are the best chest exercises for building pecs?');
    assert.ok(tokens.includes('chest'));
    assert.ok(tokens.includes('exercis'));
    assert.ok(tokens.includes('pec'));
    assert.ok(!tokens.includes('what'));
    assert.ok(!tokens.includes('are'));
    assert.ok(!tokens.includes('the'));
  });

  // 3. Similarity Calculation
  test('calculateSimilarity returns 1.0 for exact matches', () => {
    const score = chatbot.calculateSimilarity('What is today workout?', 'What is today workout?');
    assert.strictEqual(score, 1.0);
  });

  test('calculateSimilarity returns high similarity (>= 0.70) for similar questions', () => {
    const q1 = 'How does progressive overload work in this app?';
    const q2 = 'Explain progressive overload';
    const score = chatbot.calculateSimilarity(q1, q2);
    assert.ok(score >= 0.70, `Expected score >= 0.70, got ${score}`);
  });

  test('calculateSimilarity returns low similarity for different topics', () => {
    const q1 = 'How does progressive overload work?';
    const q2 = 'What are Golden Era aesthetic proportions?';
    const score = chatbot.calculateSimilarity(q1, q2);
    assert.ok(score < 0.50, `Expected score < 0.50, got ${score}`);
  });

  // 4. Strict Scope Enforcement
  test('isQueryInScope allows app and gym related questions', () => {
    const validQuestions = [
      'What workout is scheduled today?',
      'How does progressive overload work?',
      'Tell me about chest exercises',
      'What are the Golden Era aesthetic ratios?',
      'How does muscle recovery tracking work?',
      'How does the rest timer chime work?',
      'How do I sync with Supabase cloud?',
      'Can I log weight in lbs?',
      'How to add custom exercises?',
      'Hi',
      'Who are you?'
    ];

    for (const q of validQuestions) {
      assert.strictEqual(chatbot.isQueryInScope(q), true, `Failed for query: "${q}"`);
    }
  });

  test('isQueryInScope rejects queries unrelated to IronLog / gym training', () => {
    const offTopicQuestions = [
      'What is the capital of France?',
      'Who is the president of the United States?',
      'How do I bake a chocolate cake recipe?',
      'Write a python script to sort an array',
      'What will the weather be like tomorrow in Paris?',
      'What is the current stock price of Apple?',
      'Can you write a poem about flowers?'
    ];

    for (const q of offTopicQuestions) {
      assert.strictEqual(chatbot.isQueryInScope(q), false, `Failed: "${q}" should be out of scope`);
    }
  });

  // 5. Out-of-Scope Refusal Response
  await testAsync('askChatbot returns polite refusal for off-topic query', async () => {
    global.localStorage.clear();
    const res = await chatbot.askChatbot('What is the capital of France?');
    assert.strictEqual(res.inScope, false);
    assert.match(res.response, /I can help with IronLog and gym training/);
  });

  // 6. Caching: Exact Question Cache Hit
  await testAsync('askChatbot caches initial answer and hits cache on identical question', async () => {
    global.localStorage.clear();
    const q = 'How does progressive overload work in this app?';
    
    // First query: cache miss
    const res1 = await chatbot.askChatbot(q);
    assert.strictEqual(res1.cached, false);
    assert.strictEqual(res1.hits, 1);
    assert.strictEqual(res1.inScope, true);

    // Second query: exact cache hit
    const res2 = await chatbot.askChatbot(q);
    assert.strictEqual(res2.cached, true);
    assert.strictEqual(res2.hits, 2);
    assert.strictEqual(res2.response, res1.response);
  });

  // 7. Caching: Similar Question Cache Hit
  await testAsync('askChatbot hits cache when similar question is asked with different phrasing', async () => {
    global.localStorage.clear();
    // Prime cache with first question
    await chatbot.askChatbot('How does progressive overload work in this app?');

    // Ask similar question
    const res = await chatbot.askChatbot('Explain progressive overload');
    assert.strictEqual(res.cached, true, 'Expected similar question to hit cache');
    assert.ok(res.similarity >= 70, `Expected similarity >= 70, got ${res.similarity}`);
    assert.ok(res.hits >= 2);
  });

  // 8. Cache Statistics & Reset
  test('getChatCacheStats and clearChatCache function properly', () => {
    const statsBefore = chatbot.getChatCacheStats();
    assert.ok(statsBefore.totalEntries > 0);
    assert.ok(statsBefore.totalHits > 0);

    chatbot.clearChatCache();
    const statsAfter = chatbot.getChatCacheStats();
    assert.strictEqual(statsAfter.totalEntries, 0);
    assert.strictEqual(statsAfter.totalHits, 0);
  });

  // 9. RAG Knowledge Base Retrieval
  test('retrieveRagChunks returns top relevant chunks for query', () => {
    const overloadChunks = chatbot.retrieveRagChunks('How does progressive overload work?');
    assert.ok(overloadChunks.length > 0);
    assert.strictEqual(overloadChunks[0].id, 'progressive_overload');

    const aestheticChunks = chatbot.retrieveRagChunks('Explain Steve Reeves golden ratio');
    assert.ok(aestheticChunks.length > 0);
    assert.strictEqual(aestheticChunks[0].id, 'golden_era_ratios');
  });

  // 10. RAG Live User Context & Prompt Building
  test('buildRagPrompt builds comprehensive augmented prompt with retrieved chunks', () => {
    const chunks = chatbot.retrieveRagChunks('progressive overload');
    const userContext = chatbot.buildLiveUserContext();
    const ragPrompt = chatbot.buildRagPrompt('How does progressive overload work?', chunks, userContext);

    assert.ok(ragPrompt.systemPrompt.includes('IronLog AI Coach'));
    assert.ok(ragPrompt.userPrompt.includes('RETRIEVED IRONLOG KNOWLEDGE BASE CONTEXT'));
    assert.ok(ragPrompt.userPrompt.includes('LIVE USER APPLICATION STATE'));
    assert.ok(ragPrompt.userPrompt.includes('Double Progression'));
  });

  // 11. AI Provider Configuration
  test('getAiConfig and setAiConfig persist AI model settings', () => {
    global.localStorage.clear();
    const def = chatbot.getAiConfig();
    assert.strictEqual(def.provider, 'gemini');

    chatbot.setAiConfig({ provider: 'gemini', apiKey: 'test_key_123', model: 'gemini-3.5-flash-lite' });
    const updated = chatbot.getAiConfig();
    assert.strictEqual(updated.apiKey, 'test_key_123');
    assert.strictEqual(updated.model, 'gemini-3.5-flash-lite');
  });

  // 12. Hybrid RAG Retrieval (Fallback & Chunk retrieval)
  await testAsync('retrieveHybridChunks returns local chunks when vector DB is offline', async () => {
    const res = await chatbot.retrieveHybridChunks('chest exercises');
    assert.ok(res.chunks.length > 0);
    assert.strictEqual(res.source, 'local-bm25');
  });

  // 13. Identity and Greeting Response
  test('generateLocalRagResponse properly introduces bot for "Who are you?"', () => {
    const chunks = chatbot.retrieveRagChunks('who are you');
    const res = chatbot.generateLocalRagResponse('Who are you?', chunks);
    assert.match(res, /IronLog AI Coach/);
    assert.match(res, /hypertrophy/);
  });

  // 14. Timeframe and Target Distinction (Prevent false cache hits)
  test('calculateSimilarity rejects cache matches between conflicting timeframes or muscle targets', () => {
    const simTime = chatbot.calculateSimilarity('What is my workout today?', 'wht is my tommrows workout');
    assert.ok(simTime < 0.50, `Expected low similarity between today and tomorrow, got ${simTime}`);

    const simMuscle = chatbot.calculateSimilarity('chest exercises', 'leg exercises');
    assert.ok(simMuscle < 0.50, `Expected low similarity between chest and leg exercises, got ${simMuscle}`);
  });

  // 15. Tomorrow Workout Resolution
  test('generateLocalRagResponse handles tomorrow workout inquiry accurately', () => {
    const chunks = chatbot.retrieveRagChunks('tomorrow workout');
    const res = chatbot.generateLocalRagResponse('wht is my tommrows workout', chunks);
    assert.match(res, /Tomorrow/);
    assert.match(res, /Scheduled Routine|Rest Day/);
  });

  // 16. Day After Tomorrow Workout Resolution & Timeframe Isolation
  test('generateLocalRagResponse and calculateSimilarity accurately handle day after tomorrow', () => {
    const sim = chatbot.calculateSimilarity('What is my tomorrow\'s workout', 'What is my day after tomorrow\'s workout');
    assert.ok(sim < 0.50, `Expected low similarity between tomorrow and day after tomorrow, got ${sim}`);

    const res = chatbot.resolveWorkoutScheduleQuery('What is my day after tomorrow\'s workout', new Date(2026, 11, 13, 12));
    assert.ok(res !== null);
    assert.match(res, /The Day After Tomorrow/);
    assert.match(res, /Pull A/);
  });

  await testAsync('schedule queries recognize rest days and an override beyond the weekly split', async () => {
    const stateModule = await import('../js/state.js');
    const state = stateModule.getState();
    const sunday = new Date(2026, 11, 13, 12);
    assert.match(chatbot.resolveWorkoutScheduleQuery('What is my workout today?', sunday), /Rest Day/);
    state.ov = { d: '2026-12-13', i: 10 };
    assert.match(chatbot.resolveWorkoutScheduleQuery('What is my workout today?', sunday), /Full Body/);
    state.ov = null;
  });

  await testAsync('a greeting before a question still answers for the requested exercise', async () => {
    const result = await chatbot.askChatbot('Hi, how do I do a Romanian deadlift?');
    assert.strictEqual(result.exerciseId, 'rd');
    assert.match(result.response, /Romanian Deadlift/i);
    assert.match(result.response, /hips/i);
    assert.match(result.response, /demonstration/i);
    assert.strictEqual((await chatbot.askChatbot('How do I do a dumbbell RDL?')).exerciseId, 'db_rdl');
    assert.strictEqual((await chatbot.askChatbot('Show me push-ups')).exerciseId, 'pu');
  });

  await testAsync('casual greetings get a short reply without swallowing a question', async () => {
    for (const prompt of ['hi', 'HI', 'Wassup', "What's up, coach?", 'sup']) {
      const reply = await chatbot.askChatbot(prompt);
      assert.strictEqual(reply.source, 'greeting', prompt);
      assert.match(reply.response, /Hey!/);
    }
    assert.strictEqual((await chatbot.askChatbot('who are you')).source, 'intro');
    assert.strictEqual((await chatbot.askChatbot('Wassup, how do I do push-ups?')).exerciseId, 'pu');
    assert.strictEqual((await chatbot.askChatbot('Wassup, what is the capital of France?')).inScope, false);
  });

  await testAsync('informal schedule questions use the selected routine and current targets', async () => {
    const { getState, getTodayDate, loadState } = await import('../js/state.js');
    const state = getState();
    state.p = { g: 'm', a: 28, l: 'b', h: 178, w: 75, pri: [] };
    state.ov = { d: getTodayDate(), i: 5 };
    try {
      for (const prompt of ['wht is todays workout', "what's today's workout", '2day wrkout', 'what is todays work out']) {
        const reply = await chatbot.askChatbot(prompt);
        assert.strictEqual(reply.source, 'schedule', prompt);
        assert.match(reply.response, /Legs B/);
        assert.match(reply.response, /Leg Press.*3 sets of 6–12/);
        assert.match(reply.response, /Barbell Hip Thrust/);
      }
      state.ov.i = -1;
      assert.match((await chatbot.askChatbot('wht is todays workout')).response, /Rest Day/);
      const saturday = new Date(2026, 11, 12, 12);
      assert.match(chatbot.resolveWorkoutScheduleQuery('tomorrows workout', saturday), /Tomorrow.*Rest Day/);
      assert.match(chatbot.resolveWorkoutScheduleQuery('workout in 2 days', saturday), /The Day After Tomorrow/);
    } finally {
      loadState();
    }
  });

  await testAsync('local answers and cloud context follow active edits and isolate starter workouts', async () => {
    const { getState, getTodayDate, loadState } = await import('../js/state.js');
    const state = getState();
    const date = getTodayDate();
    state.ov = { d: date, i: 0 };
    state.x = { d: date, add: ['bp'], rm: ['le'], fo: [] };
    state.a = { d: date, start: Date.now(), n: 'First gym workout', exerciseIds: ['le', 'cmp'], starter: true, sets: [] };
    try {
      const prompt = 'What is my workout today?';
      const today = () => chatbot.buildLiveUserContext(prompt).split('\n').find(line => line.includes("Today's Movements"));
      for (const answer of [today(), (await chatbot.askChatbot(prompt)).response]) {
        assert.match(answer, /Leg Extension Machine/);
        assert.doesNotMatch(answer, /Barbell Bench Press/);
      }
      state.a.starter = false;
      state.a.x = { d: date, add: ['cr'], rm: ['cmp'], fo: [] };
      for (const answer of [today(), (await chatbot.askChatbot(prompt)).response]) {
        assert.match(answer, /Seated Cable Row/);
        assert.doesNotMatch(answer, /Chest Press Machine|Barbell Bench Press/);
      }
    } finally {
      loadState();
    }
  });

  await testAsync('common app questions point to the right screens and actions', async () => {
    const answers = [
      ['Where do I find the videos?', /Play video/],
      ['How do I reset my password?', /Forgot password/],
      ['How do I add custom exercises?', /Add exercise/],
      ['How do I change my workout today?', /selector/],
      ['How do I use exercise filters?', /Clear filters/],
      ['What is my plan for muscle growth?', /Build muscle/],
      ['How do I lose fat?', /Lose fat/],
      ['Thanks', /welcome/i]
    ];
    for (const [question, expected] of answers) {
      const result = await chatbot.askChatbot(question);
      assert.match(result.response, expected, question);
    }
  });

  await testAsync('exercise and schedule follow-ups use the conversation in offline mode', async () => {
    const form = await chatbot.askChatbot('How do I do a Romanian deadlift?');
    const context = [{ sender: 'user', text: 'How do I do a Romanian deadlift?' },
      { sender: 'bot', text: form.response, source: form.source, exerciseId: form.exerciseId }];
    const video = await chatbot.askChatbot('Show me the video', { history: context });
    assert.strictEqual(video.exerciseId, 'rd');
    assert.match(video.response, /Romanian Deadlift.*demonstration/);
    const targets = await chatbot.askChatbot('What muscles does it work?', { history: context });
    assert.match(targets.response, /hamstrings.*glutes/);
    const switched = await chatbot.askChatbot('Show me a push-up video', { history: context });
    assert.strictEqual(switched.exerciseId, 'pu');
    assert.strictEqual((await chatbot.askChatbot('Show me the weather', { history: context })).inScope, false);

    const schedule = await chatbot.askChatbot("What's my workout today?");
    const tomorrow = await chatbot.askChatbot('What about tomorrow?', {
      history: [{ sender: 'bot', text: schedule.response, source: schedule.source }]
    });
    assert.strictEqual(tomorrow.source, 'schedule');
    assert.match(tomorrow.response, /Tomorrow/);
  });

  await testAsync('training recap and exercise follow-ups use working sets from the log', async () => {
    const { getState, getTodayDate, loadState } = await import('../js/state.js');
    loadState();
    const state = getState();
    const now = new Date();
    state.wu = 'lbs';
    state.s = [
      { d: getTodayDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7)), n: 'Push', sets: [{ ex: 'bp', w: 60, r: 5 }] },
      { d: getTodayDate(now), n: 'Strength', sets: [{ ex: 'bp', w: 40, r: 8, type: 'warmup' }, { ex: 'bp', w: 72.5, r: 8 }] }
    ];
    try {
      const recap = await chatbot.askChatbot('How did my training go this week?');
      assert.match(recap.response, /1 completed workout/);
      assert.match(recap.response, /1 working set/);
      const history = [{ sender: 'bot', source: 'exercise', exerciseId: 'bp', text: 'Barbell Bench Press' }];
      const latest = await chatbot.askChatbot('What did I lift last time?', { history });
      assert.match(latest.response, /159\.8 lbs × 8 reps/);
      assert.doesNotMatch(latest.response, /88\.2/);
      assert.strictEqual(latest.action, 'records');
      const best = await chatbot.askChatbot('What is my best bench press record?');
      assert.match(best.response, /159\.8 lbs/);
    } finally {
      loadState();
    }
  });

  await testAsync('personal answers use live completed workouts and weigh-ins', async () => {
    global.localStorage.clear();
    const { getState, loadState } = await import('../js/state.js');
    loadState();
    assert.match((await chatbot.askChatbot('What is my latest weight?')).response, /haven’t logged/);
    const state = getState();
    state.s = [{ d: '2026-12-11', n: 'Pull B', sets: [] }, { d: '2026-12-08', n: 'Training', sets: [] }];
    state.w = [{ d: '2026-12-12', w: 75 }];
    state.wu = 'lbs';
    assert.match((await chatbot.askChatbot('How many workouts have I logged?')).response, /\*\*2\*\*/);
    assert.match((await chatbot.askChatbot('What was my last workout?')).response, /Pull B/);
    assert.match((await chatbot.askChatbot('What is my latest weight?')).response, /165\.3 lbs/);
    state.s.push({ d: '2026-12-12', n: 'Legs A', sets: [] });
    assert.match((await chatbot.askChatbot('What was my last workout?')).response, /Legs A/);
    loadState();
  });

  test('malformed chat history recovers without dropping valid messages', () => {
    const key = 'il_chatbot_history_v5:local';
    sessionStorage.setItem(key, '{}');
    assert.deepStrictEqual(chatbot.getChatHistory(), []);
    sessionStorage.setItem(key, JSON.stringify([null, { sender: 'bot', text: 10 }, { sender: 'user', text: 'Hi' }]));
    assert.deepStrictEqual(chatbot.getChatHistory(), [{ sender: 'user', text: 'Hi' }]);
    sessionStorage.clear();
  });

  await testAsync('Gemini handles a full model name and separates instructions from the question', async () => {
    const original = global.fetch;
    global.fetch = async (url, options) => {
      assert.match(url, /\/models\/gemini-3\.5-flash-lite:generateContent$/);
      assert.ok(!url.includes('/models/models'));
      const payload = JSON.parse(options.body);
      assert.deepStrictEqual(payload.systemInstruction.parts, [{ text: 'Coach context' }]);
      assert.deepStrictEqual(payload.contents[0].parts, [{ text: 'Training question' }]);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: 'internal' }, { text: ' Sample answer ' }] } }] }));
    };
    try {
      const result = await chatbot.callCloudLlm({ systemPrompt: 'Coach context', userPrompt: 'Training question' },
        { provider: 'gemini', apiKey: 'mock', model: 'models/gemini-3.5-flash-lite' });
      assert.strictEqual(result, 'Sample answer');
    } finally {
      global.fetch = original;
    }
  });

  await testAsync('cloud streaming decodes split events and sends conversation roles correctly', async () => {
    const original = global.fetch;
    const encoder = new TextEncoder();
    const history = [{ role: 'user', content: 'First question' }, { role: 'assistant', content: 'First answer' }];
    const prompt = chatbot.buildRagPrompt('Follow-up', [], 'Training context', history);
    for (const provider of ['openai', 'gemini']) {
      const delta = provider === 'gemini'
        ? text => ({ candidates: [{ content: { parts: [{ text }] } }] })
        : content => ({ choices: [{ delta: { content } }] });
      global.fetch = async (url, options) => {
        const payload = JSON.parse(options.body);
        if (provider === 'openai') {
          assert.equal(payload.stream, true);
          assert.deepEqual(payload.messages.slice(1, 3), history);
        } else {
          assert.match(url, /streamGenerateContent\?alt=sse$/);
          assert.deepEqual(payload.contents.slice(0, 2).map(turn => turn.role), ['user', 'model']);
        }
        const bytes = encoder.encode(`data: ${JSON.stringify(delta('Set ✓'))}\r\n\r\ndata: ${JSON.stringify(delta(' complete'))}\n\ndata: [DONE]\n\n`);
        const split = bytes.indexOf(encoder.encode('✓')[0]) + 1;
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, split));
            controller.enqueue(bytes.slice(split));
            controller.close();
          }
        }), { headers: { 'content-type': 'text/event-stream' } });
      };
      try {
        const updates = [];
        const result = await chatbot.callCloudLlm(prompt, { provider, apiKey: 'mock' }, { onDelta: text => updates.push(text) });
        assert.strictEqual(result, 'Set ✓ complete');
        assert.deepEqual(updates, ['Set ✓', 'Set ✓ complete']);
      } finally {
        global.fetch = original;
      }
    }
  });

  // 19. Write-Only API Key Behavior (Preserved on empty input)
  test('setAiConfig preserves existing apiKey when updated with non-empty configuration', () => {
    chatbot.setAiConfig({ apiKey: 'secret_gemini_key_xyz', provider: 'gemini' });
    const saved = chatbot.getAiConfig();
    assert.strictEqual(saved.apiKey, 'secret_gemini_key_xyz');

    // Updating provider/model without touching apiKey retains the saved secret
    chatbot.setAiConfig({ model: 'gemini-3.5-flash-lite' });
    const updated = chatbot.getAiConfig();
    assert.strictEqual(updated.apiKey, 'secret_gemini_key_xyz');
    assert.strictEqual(updated.provider, 'gemini');
    assert.strictEqual(updated.model, 'gemini-3.5-flash-lite');
  });

  await testAsync('OpenAI connection checks explain provider failures without revealing error bodies', async () => {
    const original = global.fetch;
    const config = { provider: 'openai', apiKey: 'mock-private-value', model: 'test-model' };
    const cases = [
      [401, 'invalid_api_key', /key was rejected/],
      [401, null, /Authentication failed/],
      [403, null, /Access denied/],
      [404, 'model_not_found', /Model unavailable/],
      [429, 'insufficient_quota', /quota unavailable/],
      [429, 'credit_balance_exhausted', /credits are exhausted/],
      [429, 'project_spend_limit_exceeded', /spending or usage/],
      [429, 'rate_limit_exceeded', /Too many requests/],
      [503, null, /temporarily unavailable/],
      [400, null, /Request rejected/]
    ];
    try {
      for (const [status, code, message] of cases) {
        global.fetch = async () => Response.json({ error: {
          message: 'Private details ' + config.apiKey, code, type: code === 'credit_balance_exhausted' ? 'insufficient_quota' : null
        } }, { status });
        const outcome = await chatbot.testOpenAiConnection(config);
        assert.equal(outcome.ok, false);
        assert.match(outcome.message, message);
        assert.ok(outcome.message.includes('HTTP ' + status));
        assert.doesNotMatch(JSON.stringify(outcome), /Private details|mock-private-value/);
      }
      global.fetch = async () => { throw new TypeError('No network'); };
      assert.match((await chatbot.testOpenAiConnection(config)).message, /connection and browser/);
      global.fetch = async () => { throw new DOMException('Request expired', 'TimeoutError'); };
      assert.match((await chatbot.testOpenAiConnection(config)).message, /timed out/);
      global.fetch = async () => Response.json({ choices: [] });
      assert.match((await chatbot.testOpenAiConnection(config)).message, /no usable text/);
      global.fetch = async () => new Response('data: {"error":{"code":"insufficient_quota"}}\n\n',
        { headers: { 'content-type': 'text/event-stream' } });
      assert.match((await chatbot.testOpenAiConnection(config)).message, /quota unavailable/);
    } finally { global.fetch = original; }
  });

  await testAsync('OpenAI check uses the selected model with a fixed prompt and never calls a custom URL', async () => {
    const original = global.fetch;
    let count = 0;
    const config = { provider: 'openai', model: 'other-model', apiKey: 'mock', shareConversation: true,
      customEndpoint: 'https://example.invalid/other' };
    try {
      global.fetch = async (url, opts) => {
        count++;
        assert.equal(url, 'https://api.openai.com/v1/chat/completions');
        assert.equal(opts.headers.Authorization, 'Bearer mock');
        assert.equal(opts.redirect, 'error');
        const body = JSON.parse(opts.body);
        assert.equal(body.model, 'other-model');
        assert.equal(body.stream, true);
        assert.deepEqual(body.messages.map(m => m.content), ['This is a connection test.', 'Reply with OK.']);
        return Response.json({ choices: [{ message: { content: 'OK' } }] });
      };
      assert.equal((await chatbot.testOpenAiConnection({ ...config, apiKey: ' ' })).ok, false);
      assert.equal((await chatbot.testOpenAiConnection({ ...config, provider: 'custom' })).ok, false);
      assert.equal((await chatbot.testOpenAiConnection(config)).ok, true);
      assert.equal(count, 1);
    } finally { global.fetch = original; }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests();

