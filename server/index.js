import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import { redis } from "./redis.js";

const app = express();
app.use(cors());
app.use(express.json());
const port = process.env.PORT || 3000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const safeJson = (value) => { try { return JSON.parse(value); } catch { return null; } };

app.get("/api/health", async (_req, res) => {
  try { res.json({ ok: true, redis: await redis.ping() }); }
  catch (e) { res.status(503).json({ ok: false, error: e.message }); }
});

// 1. Cache-aside demo. Demo data is deliberately synthetic.
app.get("/api/cache/:id", async (req, res) => {
  const key = `lab:cache:user:${req.params.id}`;
  const cached = await redis.get(key);
  if (cached) return res.json({ source: "Redis 缓存", data: safeJson(cached), ttl: await redis.ttl(key) });
  await sleep(450); // simulate database latency
  const data = { id: req.params.id, name: `学习者-${req.params.id}`, role: "面试练习账号", updatedAt: new Date().toISOString() };
  await redis.set(key, JSON.stringify(data), "EX", 60);
  res.json({ source: "模拟数据库（Cache Miss）", data, ttl: 60 });
});
app.delete("/api/cache/:id", async (req, res) => {
  await redis.del(`lab:cache:user:${req.params.id}`);
  res.json({ message: "缓存已清除" });
});

// 2. Distributed lock. Token-checked release prevents deleting another owner's lock.
const releaseLockLua = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;
app.post("/api/lock", async (req, res) => {
  const resource = String(req.body.resource || "demo");
  const token = crypto.randomUUID();
  const key = `lab:lock:${resource}`;
  const acquired = await redis.set(key, token, "PX", 15000, "NX");
  if (!acquired) return res.status(409).json({ acquired: false, message: "获取锁失败：资源正被其他请求占用" });
  try {
    await sleep(1800);
    return res.json({ acquired: true, message: "获取锁成功，模拟临界区执行完成", token: token.slice(0, 8) });
  } finally {
    await redis.eval(releaseLockLua, 1, key, token);
  }
});

// 3. Atomic counter.
app.post("/api/counter/incr", async (_req, res) => {
  const value = await redis.incr("lab:counter:page-views");
  res.json({ value });
});
app.get("/api/counter", async (_req, res) => res.json({ value: Number(await redis.get("lab:counter:page-views") || 0) }));
app.delete("/api/counter", async (_req, res) => { await redis.del("lab:counter:page-views"); res.json({ value: 0 }); });

// 4. Fixed-window rate limiter. Lua makes INCR + first EXPIRE atomic.
const rateLua = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('TTL', KEYS[1])
if current > tonumber(ARGV[2]) then return {0, current, ttl} end
return {1, current, ttl}`;
app.post("/api/rate-limit", async (req, res) => {
  const clientId = String(req.body.clientId || "learner");
  const limit = 5, windowSec = 30;
  const result = await redis.eval(rateLua, 1, `lab:rate:${clientId}`, windowSec, limit);
  const [allowed, count, ttl] = result;
  res.status(allowed ? 200 : 429).json({ allowed: Boolean(allowed), count, limit, resetIn: ttl, algorithm: "固定窗口 + Lua 原子操作" });
});
app.delete("/api/rate-limit", async (_req, res) => { await redis.del("lab:rate:learner"); res.json({ message: "限流计数已重置" }); });

// 5. Sorted-set leaderboard.
app.post("/api/leaderboard/score", async (req, res) => {
  const member = String(req.body.member || "learner");
  const score = Number(req.body.score ?? 10);
  if (!Number.isFinite(score)) return res.status(400).json({ error: "score 必须是数字" });
  await redis.zadd("lab:leaderboard", score, member);
  res.json({ message: "积分已更新", member, score });
});
app.get("/api/leaderboard", async (_req, res) => {
  const rows = await redis.zrevrange("lab:leaderboard", 0, 9, "WITHSCORES");
  const data = [];
  for (let i = 0; i < rows.length; i += 2) data.push({ member: rows[i], score: Number(rows[i + 1]) });
  res.json({ data });
});
app.delete("/api/leaderboard", async (_req, res) => { await redis.del("lab:leaderboard"); res.json({ message: "排行榜已清空" }); });

// 6. Redis Streams: producer + consumer group + ack.
app.post("/api/stream", async (req, res) => {
  const task = String(req.body.task || "生成一份 RAG 测试报告");
  const id = await redis.xadd("lab:tasks", "*", "task", task, "createdAt", new Date().toISOString());
  res.json({ id, task, message: "任务已写入 Stream" });
});
app.get("/api/stream", async (_req, res) => {
  const rows = await redis.xrange("lab:tasks", "-", "+", "COUNT", 20);
  res.json({ data: rows.map(([id, fields]) => ({ id, task: fields[1], createdAt: fields[3] })) });
});
app.post("/api/stream/consume", async (_req, res) => {
  const stream = "lab:tasks", group = "lab-workers";
  try { await redis.xgroup("CREATE", stream, group, "0", "MKSTREAM"); } catch (e) { if (!String(e.message).includes("BUSYGROUP")) throw e; }
  const result = await redis.xreadgroup("GROUP", group, "worker-1", "COUNT", 1, "BLOCK", 100, "STREAMS", stream, ">");
  if (!result) return res.json({ message: "当前没有新消息", consumed: null });
  const [id, fields] = result[0][1][0];
  await sleep(300);
  await redis.xack(stream, group, id);
  res.json({ message: "Worker 已处理并 ACK", consumed: { id, task: fields[1] } });
});

// 7. Session storage.
app.post("/api/session", async (req, res) => {
  const token = crypto.randomUUID();
  const session = { userId: String(req.body.userId || "1001"), createdAt: new Date().toISOString() };
  await redis.set(`lab:session:${token}`, JSON.stringify(session), "EX", 3600);
  res.json({ token, session, expiresIn: 3600 });
});
app.get("/api/session/:token", async (req, res) => {
  const value = await redis.get(`lab:session:${req.params.token}`);
  if (!value) return res.status(404).json({ valid: false, message: "Session 不存在或已过期" });
  res.json({ valid: true, session: safeJson(value), ttl: await redis.ttl(`lab:session:${req.params.token}`) });
});
app.delete("/api/session/:token", async (req, res) => { await redis.del(`lab:session:${req.params.token}`); res.json({ message: "Session 已注销" }); });

// 8. Delayed jobs: sorted set score is the due timestamp (ms).
app.post("/api/delayed-task", async (req, res) => {
  const task = String(req.body.task || "模拟订单超时检查");
  const delaySec = Math.max(1, Math.min(3600, Number(req.body.delaySec || 10)));
  const id = crypto.randomUUID();
  const dueAt = Date.now() + delaySec * 1000;
  await redis.zadd("lab:delayed", dueAt, JSON.stringify({ id, task, dueAt }));
  res.json({ id, task, dueAt: new Date(dueAt).toISOString(), delaySec });
});
app.get("/api/delayed-task", async (_req, res) => {
  const rows = await redis.zrange("lab:delayed", 0, -1, "WITHSCORES");
  const data = [];
  for (let i = 0; i < rows.length; i += 2) data.push({ ...safeJson(rows[i]), dueAt: new Date(Number(rows[i + 1])).toISOString(), due: Number(rows[i + 1]) <= Date.now() });
  res.json({ data });
});
app.post("/api/delayed-task/run-due", async (_req, res) => {
  const now = Date.now();
  const due = await redis.zrangebyscore("lab:delayed", 0, now, "LIMIT", 0, 10);
  if (due.length) await redis.zrem("lab:delayed", ...due);
  res.json({ processed: due.map(safeJson), count: due.length, note: "演示版手动触发；生产环境需用原子抢占/Worker、重试和幂等机制" });
});

app.get("/api/overview", async (_req, res) => {
  const info = await redis.info("server");
  const version = info.match(/redis_version:([^\r\n]+)/)?.[1] || "unknown";
  res.json({ redisVersion: version, connected: redis.status === "ready" });
});

app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
