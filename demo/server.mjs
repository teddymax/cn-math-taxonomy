import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || '/app/data';
const PORT = Number(process.env.PORT || 8099);
const STATIC_DIR = path.join(__dirname, 'static');

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
}

const patterns = readJson('patterns.json');
const topics = readJson('topics.json');
const dependencies = readJson('dependencies.json');
const questions = readJson('questions.json');

const topicIndex = {};
for (const t of topics) {
  topicIndex[t.id] = {
    id: t.id,
    name: t.name,
    grade: t.grade,
    chapter: t.chapter,
    domain: t.domain,
    subject: t.subject || null,
  };
}

const questionsByTopic = {};
const questionById = {};
for (const q of questions) {
  questionById[q.id] = q;
  if (!questionsByTopic[q.topicId]) questionsByTopic[q.topicId] = [];
  questionsByTopic[q.topicId].push({
    id: q.id,
    type: q.type,
    difficulty: q.difficulty,
    prompt: q.prompt,
    choices: q.choices || null,
    answer: q.answer,
    explanation: q.explanation || '',
  });
}
for (const tid of Object.keys(topicIndex)) {
  topicIndex[tid].questionCount = (questionsByTopic[tid] || []).length;
}

const prereqOf = {};
const successorsOf = {};
for (const e of dependencies) {
  if (!prereqOf[e.topicId]) prereqOf[e.topicId] = [];
  prereqOf[e.topicId].push({ id: e.prerequisiteId, strength: e.strength, reason: e.reason || '' });
  if (!successorsOf[e.prerequisiteId]) successorsOf[e.prerequisiteId] = [];
  successorsOf[e.prerequisiteId].push({ id: e.topicId, strength: e.strength });
}

function patternMembership(tid) {
  const out = [];
  for (const s of patterns.slices || []) {
    if ((s.topicIds || []).includes(tid)) {
      out.push({
        sliceId: s.id,
        sliceName: s.name,
        grade: s.grade,
        stage: s.stage,
        peerCount: (s.topicIds || []).length,
        connections: (s.connections || []).filter(c => c.from === tid || c.to === tid),
      });
    }
  }
  return out;
}

function normalizeAnswer(s) {
  return String(s).trim().toLowerCase().replace(/[\s，,。．]/g, '').replace(/（/g, '(').replace(/）/g, ')');
}

function checkAnswer(questionId, given) {
  const q = questionById[questionId];
  if (!q) return { error: '题目不存在' };
  if (given === undefined || given === null || String(given).trim() === '') {
    return { error: '未作答' };
  }
  const ok = normalizeAnswer(q.answer) === normalizeAnswer(given);
  return {
    correct: ok,
    questionId,
    given: String(given),
    expected: q.answer,
    explanation: q.explanation || '',
    note: q.type === 'numeric'
      ? 'numeric 题答案经规范化比较（忽略空白与中英文标点）；verify 表达式用于数据校验，不作为判分依据。'
      : 'choice 题按选项 key 判分。',
  };
}

function prereqChain(tid, maxDepth = 5) {
  if (!topicIndex[tid]) return { error: '知识点不存在' };
  const seen = new Set([tid]);
  const levels = [];
  let frontier = [{ id: tid, depth: 0 }];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    const bucket = [];
    for (const node of frontier) {
      for (const p of prereqOf[node.id] || []) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        bucket.push({
          id: p.id,
          name: topicIndex[p.id] ? topicIndex[p.id].name : p.id,
          grade: topicIndex[p.id] ? topicIndex[p.id].grade : null,
          strength: p.strength,
          reason: p.reason,
          of: node.id,
        });
        next.push({ id: p.id, depth: d + 1 });
      }
    }
    if (!bucket.length) break;
    levels.push(bucket);
    frontier = next;
  }
  return { topicId: tid, topicName: topicIndex[tid].name, maxDepth, levels };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, obj, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host}`);
  } catch {
    return sendJson(res, { error: 'Bad request' }, 400);
  }
  const pathname = url.pathname;

  if (pathname === '/api/patterns') return sendJson(res, patterns);
  if (pathname === '/api/topics') return sendJson(res, topicIndex);
  if (pathname === '/api/health') {
    return sendJson(res, {
      ok: true,
      dataDir: DATA_DIR,
      topicCount: Object.keys(topicIndex).length,
      questionCount: questions.length,
      dependencyCount: dependencies.length,
      sliceCount: (patterns.slices || []).length,
      connectionCount: (patterns.slices || []).reduce((n, s) => n + (s.connections || []).length, 0),
    });
  }

  if (pathname === '/api/topic') {
    const tid = url.searchParams.get('id');
    if (!tid || !topicIndex[tid]) return sendJson(res, { error: '知识点不存在' }, 404);
    return sendJson(res, {
      ...topicIndex[tid],
      prereqs: prereqOf[tid] || [],
      successors: successorsOf[tid] || [],
      questions: questionsByTopic[tid] || [],
      patterns: patternMembership(tid),
    });
  }

  if (pathname === '/api/questions') {
    const tid = url.searchParams.get('topicId');
    if (!tid) return sendJson(res, { error: '缺少 topicId' }, 400);
    return sendJson(res, {
      topicId: tid,
      topicName: topicIndex[tid] ? topicIndex[tid].name : tid,
      questions: questionsByTopic[tid] || [],
    });
  }

  if (pathname === '/api/question') {
    const qid = url.searchParams.get('id');
    const q = questionById[qid];
    if (!q) return sendJson(res, { error: '题目不存在' }, 404);
    return sendJson(res, q);
  }

  if (pathname === '/api/prereqs') {
    const tid = url.searchParams.get('id');
    const depth = Math.min(Math.max(Number(url.searchParams.get('depth') || 5), 1), 8);
    return sendJson(res, prereqChain(tid, depth));
  }

  if (pathname === '/api/check' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 8192) req.destroy();
    });
    req.on('end', () => {
      try {
        const input = JSON.parse(body || '{}');
        sendJson(res, checkAnswer(input.questionId, input.answer));
      } catch {
        sendJson(res, { error: '请求体不是合法 JSON' }, 400);
      }
    });
    return;
  }

  if (req.method !== 'GET') return sendJson(res, { error: 'Method not allowed' }, 405);

  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.resolve(STATIC_DIR, rel);
  if (!full.startsWith(STATIC_DIR + path.sep)) return sendJson(res, { error: 'Forbidden' }, 403);
  fs.readFile(full, (err, buf) => {
    if (err) return sendJson(res, { error: 'Not found' }, 404);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(buf);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`taxonomy-demo listening on http://0.0.0.0:${PORT}`);
  console.log(`DATA_DIR=${DATA_DIR} topics=${Object.keys(topicIndex).length} questions=${questions.length} deps=${dependencies.length}`);
});
