# Redis Interview Lab

一个面向 Node.js 后端开发与面试学习者的 Redis 交互式实验项目。包含 React 前端、Express API、ioredis 和 Docker Compose。

## 覆盖的 8 个业务场景

1. 缓存 Cache Aside：命中、未命中、TTL、清理缓存
2. 分布式锁：`SET NX PX` + Lua token 校验释放
3. 原子计数器：`INCR`
4. API 限流：固定窗口 + Lua 原子操作
5. 排行榜：Sorted Set
6. 消息队列：Redis Stream、Consumer Group、ACK
7. Session：创建、查询、TTL、注销
8. 延迟任务：Sorted Set 到期扫描（教学演示版）

## 环境要求

- Node.js 20+
- Docker Desktop / Docker Engine + Docker Compose
- npm

## 启动

```bash
# 1. 启动 Redis
docker compose up -d

# 2. 安装依赖
npm install

# 3. 启动前后端开发服务
npm run dev
```

打开：

- 前端：http://localhost:5173
- API 健康检查：http://localhost:3000/api/health

停止 Redis：

```bash
docker compose down
```

清除 Redis 数据卷（会删除本项目 Redis 持久化数据）：

```bash
docker compose down -v
```

## 项目结构

```text
redis-interview-lab/
├── client/
│   └── src/
│       ├── main.jsx       # 学习页面、场景交互
│       └── style.css
├── server/
│   ├── index.js           # 8 组 REST API
│   └── redis.js           # ioredis 连接
├── docker-compose.yml
├── package.json
└── vite.config.js
```

## 推荐学习顺序

缓存 → 计数器 → 限流 → 分布式锁 → ZSet 排行榜 → Stream → Session → 延迟任务。

每个场景建议按这个顺序练习：

1. 先阅读「核心知识点」和命令。
2. 在右侧点击执行，观察 API 返回值。
3. 打开两个浏览器标签页测试并发行为（尤其是分布式锁）。
4. 阅读面试问题，尝试脱离页面口述。
5. 用 Redis CLI 检查真实数据：

```bash
docker exec -it redis-interview-lab redis-cli
KEYS lab:*
TTL lab:cache:user:1001
GET lab:counter:page-views
ZRANGE lab:leaderboard 0 -1 WITHSCORES
XRANGE lab:tasks - +
```

## API 列表

| 场景 | API |
|---|---|
| 缓存 | `GET/DELETE /api/cache/:id` |
| 分布式锁 | `POST /api/lock` |
| 计数器 | `GET/POST/DELETE /api/counter`、`POST /api/counter/incr` |
| 限流 | `POST/DELETE /api/rate-limit` |
| 排行榜 | `GET/POST/DELETE /api/leaderboard`、`POST /api/leaderboard/score` |
| Stream | `GET/POST /api/stream`、`POST /api/stream/consume` |
| Session | `POST /api/session`、`GET/DELETE /api/session/:token` |
| 延迟任务 | `GET/POST /api/delayed-task`、`POST /api/delayed-task/run-due` |

## 教学边界与生产注意事项

这是用于学习和本地实验的最小可运行版本，不是开箱即用的生产系统。

- 分布式锁演示了唯一 token 和 Lua 安全释放；生产级锁还需评估租约续期、故障转移和 fencing token。
- 限流示例是固定窗口算法；生产环境可能需要滑动窗口或令牌桶，并按租户、用户、API 做隔离。
- Stream 示例展示生产、消费、ACK；生产系统还要实现 Pending 恢复、重试、死信和幂等。
- 延迟任务示例用 ZSet 保存到期时间，采用手动触发；生产系统需要原子抢占、持久 Worker、重试和幂等。
- Session 示例仅用于演示；生产环境要保护 Token、Cookie、CSRF 和权限边界。
- 不要把本项目的演示数据、默认配置或锁实现未经评估直接用于关键生产业务。

## 常见问题

**Redis 未连接？**

```bash
docker compose ps
docker compose logs redis
docker exec -it redis-interview-lab redis-cli ping
```

预期返回 `PONG`。确保本机 6379 端口没有被其他 Redis 服务占用。

**端口冲突？**

修改 `docker-compose.yml` 左侧映射端口，并通过 `REDIS_URL` 环境变量调整后端连接地址。
