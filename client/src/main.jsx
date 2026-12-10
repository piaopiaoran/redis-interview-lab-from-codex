import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, ArrowRight, BookOpen, Boxes, CheckCircle2, CircleHelp, Code2, Database, Gauge, LockKeyhole, MessageSquareText, Play, RefreshCw, Server, Timer, Trophy, Users, Zap } from "lucide-react";
import "./style.css";

const scenarios = [
  { id:"cache", n:"01", title:"缓存 Cache", group:"性能优化", icon:Database, desc:"Cache Aside：先查 Redis，未命中再查数据库并回填缓存。", concept:"缓存命中 / 未命中、TTL、缓存一致性", commands:"GET user:1001\\nSET user:1001 '{...}' EX 60\\nDEL user:1001", interview:"缓存穿透、缓存击穿、缓存雪崩分别是什么？如何处理？", caution:"示例使用模拟数据库。生产环境要设计缓存失效、更新策略和空值缓存。" },
  { id:"lock", n:"02", title:"分布式锁", group:"并发控制", icon:LockKeyhole, desc:"SET NX PX 获取锁，Lua 校验 token 后释放，避免误删他人的锁。", concept:"互斥、租约、唯一 token、Lua 原子释放", commands:"SET lock:order:1 token NX PX 15000\\nEVAL release.lua 1 lock:order:1 token", interview:"为什么不能 SETNX 后再单独 EXPIRE？锁过期但业务未执行完怎么办？", caution:"这是教学级单 Redis 锁。严格一致性场景要评估故障转移、续租和 fencing token。" },
  { id:"counter", n:"03", title:"原子计数器", group:"数据统计", icon:Zap, desc:"INCR 在 Redis 内原子递增，适合简单计数和序列号。", concept:"原子操作、并发安全、计数持久化", commands:"INCR page:views\\nINCRBY page:views 10\\nGET page:views", interview:"多个 Node.js 实例同时 INCR，为什么不会发生读改写覆盖？", caution:"高频计数可先聚合再批量落库；注意 key 热点和数据最终落库。" },
  { id:"rate", n:"04", title:"API 限流", group:"流量治理", icon:Gauge, desc:"固定窗口计数器 + Lua，将 INCR 和首次 EXPIRE 合并为原子操作。", concept:"固定窗口、滑动窗口、令牌桶、漏桶", commands:"INCR rate:user:1001\\nEXPIRE rate:user:1001 30", interview:"固定窗口边界为什么可能出现突发流量？令牌桶如何改善？", caution:"演示限制为每 30 秒 5 次。生产环境要按用户/API/模型维度配置，并处理集群 key。" },
  { id:"leaderboard", n:"05", title:"排行榜", group:"数据结构", icon:Trophy, desc:"Sorted Set 根据 score 自动排序，支持范围查询和排名。", concept:"ZADD、ZREVRANGE、ZREVRANK、成员唯一", commands:"ZADD rank:score 100 user1\\nZREVRANGE rank:score 0 9 WITHSCORES", interview:"为什么排行榜适合 ZSet？同分时如何设计业务排序规则？", caution:"排行榜要明确同分规则、分页方式和数据重建策略。" },
  { id:"stream", n:"06", title:"消息队列 Stream", group:"异步任务", icon:MessageSquareText, desc:"XADD 生产消息，消费组读取，处理成功后 XACK。", concept:"Stream、Consumer Group、Pending、ACK", commands:"XADD tasks * task 'generate report'\\nXGROUP CREATE tasks workers 0 MKSTREAM\\nXREADGROUP GROUP workers c1 COUNT 1 STREAMS tasks >", interview:"消费者处理一半宕机怎么办？如何处理 Pending、重试和死信？", caution:"示例消费后 ACK。生产环境还要实现 Pending 恢复、重试次数、死信和幂等。" },
  { id:"session", n:"07", title:"Session 管理", group:"身份与会话", icon:Users, desc:"把会话数据放在 Redis，多实例服务共享登录态。", concept:"Token、TTL、续期、注销", commands:"SET session:token '{userId:1001}' EX 3600\\nGET session:token\\nDEL session:token", interview:"为什么多实例部署时 Session 可以放 Redis？如何处理续期和登出？", caution:"真实系统不要把敏感凭据明文写日志；Token 应随机、不可预测并做好权限校验。" },
  { id:"delayed", n:"08", title:"延迟任务", group:"任务调度", icon:Timer, desc:"ZSet score 存执行时间，Worker 拉取到期任务。", concept:"到期扫描、抢占、重试、幂等", commands:"ZADD delayed 1796800000000 order:1001\\nZRANGEBYSCORE delayed -inf now", interview:"为什么 ZSet 能实现延迟队列？多 Worker 如何避免重复执行？", caution:"演示采用手动触发并删除到期项。生产环境需要 Lua 原子抢占或可靠队列方案。" }
];

async function api(path, options={}) {
  const response = await fetch(`/api${path}`, { headers: { "Content-Type":"application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}
function App() {
  const [active,setActive] = useState("cache");
  const [result,setResult] = useState(null);
  const [error,setError] = useState("");
  const [health,setHealth] = useState("checking");
  const [loading,setLoading] = useState(false);
  const [form,setForm] = useState({ id:"1001", resource:"inventory:sku-1", member:"learner", score:120, task:"生成一份 RAG 测试报告", delaySec:10, userId:"1001", token:"" });
  const current = scenarios.find(s=>s.id===active);
  const update = (k,v)=>setForm(p=>({...p,[k]:v}));
  const run = async (fn) => { setLoading(true); setError(""); setResult(null); try { setResult(await fn()); } catch(e) { setError(e.message); } finally { setLoading(false); } };
  useEffect(()=>{ api("/health").then(()=>setHealth("connected")).catch(()=>setHealth("offline")); },[]);
  const clear = async () => {
    const paths = {cache:`/cache/${form.id}`, counter:"/counter", leaderboard:"/leaderboard", rate:"/rate-limit"};
    if (paths[active]) await run(()=>api(paths[active],{method:"DELETE"}));
    else setResult({message:"此场景没有单独的清理按钮。可以通过重新创建或等待 TTL 验证。"});
  };
  const execute = () => {
    const body = (obj)=>({method:"POST",body:JSON.stringify(obj)});
    const actions = {
      cache:()=>api(`/cache/${form.id}`),
      lock:()=>api("/lock",body({resource:form.resource})),
      counter:()=>api("/counter/incr",body({})),
      rate:()=>api("/rate-limit",body({clientId:"learner"})),
      leaderboard:()=>api("/leaderboard/score",body({member:form.member,score:Number(form.score)})),
      stream:()=>api("/stream",body({task:form.task})),
      session:()=>api("/session",body({userId:form.userId})),
      delayed:()=>api("/delayed-task",body({task:form.task,delaySec:Number(form.delaySec)}))
    };
    run(actions[active]);
  };
  const secondary = () => {
    const actions = {
      cache:()=>api(`/cache/${form.id}`,{method:"DELETE"}),
      counter:()=>api("/counter"),
      rate:()=>api("/rate-limit", {method:"DELETE"}),
      leaderboard:()=>api("/leaderboard"),
      stream:()=>api("/stream"),
      session:()=>form.token ? api(`/session/${form.token}`) : Promise.reject(new Error("先创建 Session，再把 token 粘贴到输入框")),
      delayed:()=>api("/delayed-task"),
      lock:()=>api("/lock", {method:"POST",body:JSON.stringify({resource:form.resource})})
    };
    run(actions[active]);
  };
  const consume = ()=>run(()=>api("/stream/consume",{method:"POST"}));
  const runDue = ()=>run(()=>api("/delayed-task/run-due",{method:"POST"}));
  const input = (label,key,type="text") => <label className="field"><span>{label}</span><input type={type} value={form[key]} onChange={e=>update(key,e.target.value)} /></label>;
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Boxes size={21}/></div><div><b>Redis Lab</b><small>INTERVIEW PRACTICE</small></div></div>
      <div className="side-label">学习路径</div>
      <button className={`nav-item ${active==="overview"?"active":""}`} onClick={()=>setActive("overview")}><Activity size={17}/>总览仪表盘</button>
      <div className="side-label">8 个实战场景</div>
      {scenarios.map(s=><button key={s.id} className={`nav-item ${active===s.id?"active":""}`} onClick={()=>{setActive(s.id);setResult(null);setError("");}}><s.icon size={17}/><span>{s.n}　{s.title}</span></button>)}
      <div className="sidebar-bottom"><div className={`status-dot ${health}`}></div><span>Redis {health==="connected"?"已连接":health==="offline"?"未连接":"检测中"}</span><small>localhost:6379</small></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">学习实验室 <span>/</span> {active==="overview"?"总览":current.title}</div><div className="top-right"><span className="tag"><Server size={13}/> Node.js + ioredis</span><span className="tag"><Code2 size={13}/> React</span></div></header>
      <section className="content">
        {active==="overview" ? <><div className="hero"><div><div className="eyebrow">HANDS-ON REDIS LEARNING</div><h1>把 Redis 知识，变成<br/><em>可运行的实战经验。</em></h1><p>面向后端面试与真实业务场景的交互式实验室。每个场景都包含概念、命令、在线测试和面试思考题。</p><button className="primary" onClick={()=>setActive("cache")}><Play size={16}/>开始第一个实验 <ArrowRight size={16}/></button></div><div className="hero-art"><div className="orbit orbit1"></div><div className="orbit orbit2"></div><div className="redis-cube"><Database size={58}/><b>REDIS</b></div><span className="float-chip chip-a">IN-MEMORY</span><span className="float-chip chip-b">LOW LATENCY</span><span className="float-chip chip-c">DATA STRUCTURES</span></div></div>
          <div className="stats"><div className="stat"><span>实战场景</span><b>08</b><small>覆盖常见 Redis 业务用法</small></div><div className="stat"><span>核心技术</span><b>ioredis</b><small>Node.js Redis 客户端</small></div><div className="stat"><span>运行方式</span><b>本地</b><small>Docker Compose 一键启动 Redis</small></div></div>
          <div className="section-head"><div><h2>选择一个场景开始练习</h2><p>先理解业务问题，再动手执行，最后尝试回答面试题。</p></div><span className="muted">8 MODULES</span></div>
          <div className="scenario-grid">{scenarios.map(s=><button className="scenario-card" key={s.id} onClick={()=>setActive(s.id)}><div className="card-top"><div className="card-icon"><s.icon size={19}/></div><span>{s.n}</span></div><h3>{s.title}</h3><p>{s.desc}</p><div className="card-foot"><span>{s.group}</span><ArrowRight size={16}/></div></button>)}</div>
        </> : <><div className="page-heading"><div><div className="eyebrow">REDIS SCENARIO {current.n}</div><h1>{current.title}</h1><p>{current.desc}</p></div><span className="module-tag">{current.group}</span></div>
          <div className="workspace">
            <section className="panel learn-panel"><div className="panel-title"><BookOpen size={17}/><h2>知识卡片</h2></div><div className="concept"><small>核心知识点</small><b>{current.concept}</b></div><div className="sub-title">常用 Redis 命令</div><pre className="code"><code>{current.commands}</code><button onClick={()=>navigator.clipboard?.writeText(current.commands)} title="复制命令">复制</button></pre><div className="sub-title"><CircleHelp size={15}/> 面试官可能会问</div><div className="question">{current.interview}</div><div className="tip"><Zap size={16}/><span>{current.caution}</span></div></section>
            <section className="panel test-panel"><div className="panel-title"><Play size={17}/><h2>动手测试</h2><span className="live-pill">LIVE API</span></div><p className="panel-desc">点击按钮，真实调用本地 Node.js API 并读写 Redis。</p>
              {active==="cache" && input("用户 ID","id")}
              {active==="lock" && input("锁资源名称","resource")}
              {active==="leaderboard" && <>{input("成员名称","member")}{input("积分","score","number")}</>}
              {active==="stream" && input("任务内容","task")}
              {active==="session" && <>{input("用户 ID","userId")}{input("查询 Token（创建后粘贴）","token")}</>}
              {active==="delayed" && <>{input("任务内容","task")}{input("延迟秒数（1–3600）","delaySec","number")}</>}
              {active==="counter" && <div className="metric-box"><small>当前页面访问计数</small><b>INCR</b><span>每次点击执行一次原子递增</span></div>}
              {active==="rate" && <div className="metric-box"><small>固定窗口限流规则</small><b>5 次 / 30 秒</b><span>连续点击测试第 6 次请求</span></div>}
              <div className="actions"><button className="primary" disabled={loading} onClick={execute}>{loading?<RefreshCw className="spin" size={16}/>:<Play size={16}/>}执行测试</button><button className="secondary" disabled={loading} onClick={secondary}>查询 / 辅助操作</button></div>
              {active==="stream" && <button className="text-action" onClick={consume}>消费一条消息并 ACK →</button>}
              {active==="delayed" && <button className="text-action" onClick={runDue}>手动执行已到期任务 →</button>}
              {active==="session" && <div className="micro-hint">创建成功后，复制返回的 token 到上方输入框，再点「查询 / 辅助操作」验证 Session。</div>}
              {active==="lock" && <div className="micro-hint">锁会持有约 1.8 秒。可在两个浏览器标签页同时点击，观察一个成功、另一个冲突。</div>}
              {active==="rate" && <div className="micro-hint">点击执行测试 6 次，观察第 6 次返回 HTTP 429。可用辅助操作重置计数。</div>}
              {error && <div className="error"><b>请求失败</b><span>{error}</span></div>}
              {result && <div className="result"><div className="result-head"><CheckCircle2 size={16}/>执行结果</div><pre>{JSON.stringify(result,null,2)}</pre>{result.token && <button className="text-action" onClick={()=>update("token",result.token)}>使用返回的 Token（复制完整 token）</button>}</div>}
            </section>
          </div>
          <div className="bottom-nav"><button onClick={()=>setActive("overview")}>← 返回总览</button><button onClick={()=>setActive(scenarios[(scenarios.findIndex(s=>s.id===active)+1)%scenarios.length].id)}>下一个场景 <ArrowRight size={15}/></button></div>
        </>}
        <footer>Redis Interview Lab <span>学习用途 · 本地模拟数据 · 不建议直接用于生产</span></footer>
      </section>
    </main>
  </div>;
}
createRoot(document.getElementById("root")).render(<App/>);
