---
name: api-idempotency
description: 接口幂等性测试策略参考，覆盖 POST/PUT/PATCH/DELETE 写操作的【流水幂等】（幂等键防重复创建）和【状态幂等】（乐观锁防并发覆盖）。每类按【适用场景 / 测试方法（含造数、并发度、SQL 更新条数追踪） / 验证点（标注 [接口]/[DB]/[日志]/[缓存]） / 注意事项】呈现。GET 接口天然幂等，无需使用本 Skill。由 api-test-case-generator 按需调用，也可在验证写操作幂等性时直接使用。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# 接口幂等性测试策略

> **GET 接口天然幂等**：GET 请求只读、无副作用，多次调用结果一致，无需幂等验证。
> 本 Skill 仅适用于 **POST / PUT / PATCH / DELETE** 等会产生状态变更或数据写入的接口。

## 通用约定

- **幂等分类**
  - **流水幂等**：基于幂等键（idempotency-key）防止重复**创建**数据 → 适用 POST 创建类接口（下单、付款、发券）
  - **状态幂等**：基于原状态乐观锁防止并发**覆盖** → 适用 PUT/PATCH 状态变更类接口（订单流转、审批通过）
- **验证点数据源标签**：`[接口]` / `[DB]` / `[日志]` / `[缓存]`
- **DB 校验是核心**：幂等用例必须直接 SQL 查 `COUNT(*)` / `affected_rows` / 状态字段，不能只信接口返回
- **并发用例并发度 ≥ 5**：用 `CountDownLatch` / 压测工具发起真正并发，避免线程内串行伪并发
- **SQL 更新条数追踪**：状态幂等的核心证据是 `UPDATE` 语句返回的 `affected_rows`

---

## 一、流水幂等

### 1.1 单次请求

**适用场景**
- ✅ 任何带幂等键的创建类接口
- ✅ 验证幂等键基础链路是否打通

**测试方法**
- 客户端按规则生成合法幂等键（如 UUID v4 / 时间戳 + 业务前缀 + 随机数）
- 单次调用接口，传入幂等键 + 完整业务参数
- 等待响应

**验证点**
- `[接口]` 返回 `200` / `201` + 业务成功响应（含资源 ID）
- `[DB]` 业务主表新增**恰好 1 条**记录，字段值与请求一致
- `[DB]` 幂等记录表（如 `idempotency_record`）新增 1 条，关联业务记录 ID
- `[缓存]` 若使用 Redis 做幂等键去重，对应 key 存在且 TTL 合理（通常 24h~7d）
- `[日志]` 业务正常日志，无异常堆栈

**注意事项**
- ⚠️ 幂等键存储介质决定了幂等保障强度——纯 Redis 无持久化在 Redis 重启时会丢失幂等记忆
- ⚠️ 推荐双写：DB 唯一索引 + Redis 缓存，兼顾性能与可靠性

---

### 1.2 重复请求 ⭐ 核心场景

**适用场景**
- ✅ 任何流水幂等接口的核心验证点
- ✅ 模拟客户端网络重试场景

**测试方法**
- **完全相同的请求**：相同幂等键 + 相同业务参数 + 相同 token，重复调 N 次（N ≥ 3）
- **请求间隔变化**：
  - 紧密重试：连续 3 次（模拟前端 retry）
  - 隔秒重试：每 1s 重试一次
  - 长间隔重试：首次后 1h 再重试（验证幂等键 TTL 边界）
- **不同业务参数 + 相同幂等键**（重要的反例）：第二次请求改变金额或商品 ID
- **批量并发重复**：5 个线程同时发起相同幂等键请求

**验证点**
- 完全相同重试：
  - `[接口]` 首次返回成功；后续 N-1 次返回**与首次完全一致**的响应（含业务 ID），不能返回 `409` 或错误码（按业务约定，部分团队约定返回特定的"重复请求"标识）
  - `[DB]` 业务主表**恰好 1 条**记录（`COUNT(*) WHERE business_id = X` = 1）
  - `[DB]` 关联表（库存扣减、流水、消息）也恰好 1 次副作用
  - `[日志]` 后续请求记录"幂等命中，跳过执行"日志
- 不同参数 + 相同幂等键：
  - **必须**返回错误（通常 `400` / `409`），文案明确"幂等键参数不一致"
  - `[DB]` 不能产生新记录，原记录不被修改
  - `[日志]` 记录幂等冲突告警（通常意味着客户端 bug）
- 长间隔重试 vs TTL：
  - TTL 内：行为同"完全相同重试"
  - TTL 外：按业务约定（多数业务允许 TTL 过期后视为新请求；金融场景应继续拦截）

**注意事项**
- ⚠️ 不同参数同幂等键是常见客户端 bug——必须明确拒绝，否则会出现"金额被覆盖"严重问题
- ⚠️ 验证点必须 `[DB]` 直查，**不能只看接口响应**——存在 bug 是接口看似返回成功但 DB 重复落库
- ⚠️ 关联副作用（消息、扣库存）的幂等需独立校验，主表幂等 ≠ 全局幂等

---

### 1.3 幂等键格式与生成规则

**适用场景**
- ✅ 团队已规范幂等键生成规则（前缀 + 时间戳 + 业务码 + 随机数）
- ❌ 不适用：业务没有显式定义幂等键格式（此时格式校验本身就是缺陷）

**测试方法**
- **格式合规造数**：按规则生成 1000 个键
- **长度边界**：传 `length = 0 / 1 / Min / Max / Max+1` 的键
- **字符集边界**：纯数字 / 纯字母 / 含特殊字符 / 含中文 / 含 emoji
- **批量唯一性**：短时间内（1ms 内）同一线程生成 10000 个键
- **并发唯一性**：50 个线程并发各生成 1000 个键（共 50000 个）

**验证点**
- 格式校验：
  - `[接口]` 不符合规则的键返回 `400` + 文案明确"幂等键格式错误，要求 XXX"
  - `[DB]` 非法键不落库
- 长度边界：
  - `Max+1` 长度的键被拒绝（避免 DB 列长度溢出）
- 唯一性：
  - 50000 个键无任何重复（用 SET 去重后大小 == 50000）
  - 若发现重复 → 生成算法存在缺陷（如时间戳精度不够 + 随机数空间过小）
- 极端并发：
  - 多客户端并发生成的键**全局唯一**（如使用 UUID 应天然唯一；使用业务编号需验证号段分配机制）

**注意事项**
- ⚠️ 业务前缀类幂等键（如 `ORDER_` 开头）需验证不同业务前缀不冲突
- ⚠️ 时间戳 + 随机数的组合需验证随机数空间——10ms 内 1000 并发，3 位随机数会碰撞

---

### 1.4 幂等键非法场景

**适用场景**
- ✅ 任何流水幂等接口的反向验证

**测试方法**

| 场景 | 操作 |
|------|------|
| 不传幂等键 | header / body 中完全不含幂等键字段 |
| 传 `null` | 显式传 `null` |
| 传 `""` | 空字符串 |
| 传 `" "` | 空白字符 |
| 超长值 | 超过格式约定最大长度 |
| 特殊字符 | SQL 注入字符、控制字符、emoji |
| 跨业务键混用 | A 业务的幂等键传给 B 业务接口 |
| 跨用户键混用 | 用户 X 的幂等键被用户 Y 复用 |
| 已撤销键复用 | 业务侧主动撤销/退款后的旧幂等键再次使用 |

**验证点**
- 缺失/空值：
  - `[接口]` 返回 `400` + 文案"幂等键必填"
  - `[DB]` 不落库
- 非法格式：
  - `[接口]` 返回 `400` + 文案明确具体错误（不能 `500`）
- 跨业务/跨用户混用：
  - `[接口]` 返回 `400` 或拒绝（业务域隔离生效）
  - **关键**：不能因为另一业务/用户曾用过该键就拦截当前合法请求 → 验证业务域隔离
- 已撤销键复用：
  - `[接口]` 应返回错误（业务约定决定具体码）
  - `[DB]` 不重新创建数据

**注意事项**
- ⚠️ 业务域隔离最容易漏测——若幂等键存储未带业务标识，会出现"A 业务下单成功后，B 业务用同一键也被拦截"的诡异 bug
- ⚠️ 用户域隔离同样关键，否则会出现"恶意用户复用他人幂等键"的安全问题

---

### 1.5 业务失败后重试幂等

**适用场景**
- ✅ 接口可能因下游故障（DB 连接失败、第三方超时）失败
- ✅ 客户端会基于失败响应自动重试

**测试方法**

| 步骤 | 操作 | 模拟方式 |
|------|------|---------|
| 1 | 传合法幂等键，模拟接口失败 | mock 下游异常 / 数据库故障 / 触发限流 |
| 2 | 保持同一幂等键重新发起 | 立即重试 |
| 3 | 多次失败叠加多次重试 | 重复 1-2 步骤多次 |
| 4 | 失败后参数变更重试 | 重试时改变业务参数 |

**验证点**
- 步骤 1（业务失败）：
  - `[接口]` 返回失败状态码（`500` / `503` / 业务错误码）
  - `[DB]` 业务主表**未生成**记录（事务回滚正确）
  - `[DB]` 幂等记录表的状态为 `PROCESSING` 或被回滚（按设计决定，**关键是不能标记为 `SUCCESS`**）
  - `[日志]` 失败原因记录清晰
- 步骤 2（重试成功）：
  - `[接口]` 返回 `200` + 业务正常
  - `[DB]` 业务主表生成**1 条**记录（不是 0 也不是多条）
  - `[DB]` 幂等记录表更新为 `SUCCESS` 状态
- 步骤 3（多次失败）：
  - 始终保持幂等键的"已成功记忆"逻辑正确——任何一次成功后，后续重试均命中已成功结果
- 步骤 4（参数变更）：
  - 应被识别为参数不一致，返回错误（参考 1.2）

**注意事项**
- ⚠️ 失败时幂等记录的处理是难点——若失败后立即写入 `FAILED` 状态，重试会因为已存在记录而被错误拦截
- ⚠️ 推荐"幂等记录二阶段提交"：先 `PROCESSING` → 业务成功后 `SUCCESS` → 失败后清理或保留为 `FAILED` 但允许重试
- ⚠️ 必须明确"哪些失败可重试，哪些不可重试"——业务校验失败（`400`）不应重试，下游超时（`503`）应重试

---

## 二、状态幂等

**核心机制**：`UPDATE business_table SET status = '新状态' WHERE id = X AND status = '原状态'`
- 通过 `WHERE` 条件携带原状态形成乐观锁
- 验证锚点：SQL 执行后的 `affected_rows`（受影响行数）

### 2.1 正常状态更新

**适用场景**
- ✅ 任何状态机驱动的接口（订单状态流转、审批节点流转）

**测试方法**
- 准备一条 `status = A` 的业务记录
- 调用状态变更接口，携带原状态 `A`，目标状态 `B`

**验证点**
- `[接口]` 返回 `200` + 业务成功
- `[DB]` `UPDATE` 语句的 `affected_rows = 1`
- `[DB]` 该记录状态字段从 `A` 变为 `B`
- `[DB]` 状态流水表新增 1 条（如有）记录 `A→B` 流转
- `[日志]` 状态流转业务日志记录完整

**注意事项**
- ⚠️ `affected_rows` 必须真正抓取（mybatis 直接返回 int 值），不能仅看接口 `200` 就认定成功

---

### 2.2 重复状态更新（含状态已变更后的重试）

**适用场景**
- ✅ 防止客户端重复点击 / 网络重试导致状态被反复"更新"

**测试方法**
- 准备记录 `status = A`
- 第一次：传原状态 `A` → 目标 `B`，成功
- 第二次：状态已变为 `B`，但客户端仍传原状态 `A` → 目标 `B`
- 第三次（变体）：状态已变为 `B`，传原状态 `A` → 目标 `C`（不同目标）

**验证点**
- 第二次重试：
  - `[接口]` 行为按业务约定（多数返回成功 + 提示"状态已是目标值"，少数返回错误）
  - `[DB]` `UPDATE` 的 `affected_rows = 0`（核心证据）
  - `[DB]` 状态字段保持为 `B`，不发生回退
  - `[DB]` 状态流水表**不新增**记录
- 第三次（不同目标）：
  - `[接口]` 返回错误，文案明确"当前状态不允许此操作"
  - `[DB]` `affected_rows = 0`
  - `[DB]` 状态保持为 `B`，不变为 `C`

**注意事项**
- ⚠️ `affected_rows = 0` 是状态幂等成功的标志，**不能**用 `UPDATE` 后再 `SELECT` 验证（中间存在 race condition）
- ⚠️ 若业务上"状态已是目标值"算成功，必须明确"不发起流水/不发消息/不扣库存"

---

### 2.3 并发状态更新 ⭐ 核心场景

**适用场景**
- ✅ 多客户端可能同时操作同一资源（多终端操作、批量审批、多人同时抢单）

**测试方法**

| 步骤 | 操作 | 并发度 |
|------|------|--------|
| 1 | 单条正常改状态 | 1 |
| 2 | 并发同时更新（核心） | ≥ 5 |
| 3 | 高并发边界 | ≥ 50 |
| 4 | 高并发不同目标状态 | ≥ 5 |

**关键实现**：
- 使用 `CountDownLatch` 让所有线程严格同时发起
- 或用 JMeter / Locust 压测工具集中发压
- **不能用 `Thread.sleep` + 顺序调用伪造并发**

**验证点**
- 步骤 2（5 并发同更新）：
  - `[接口]` 仅 1 个请求返回成功，其余 4 个返回业务错误（约定为 `409` Conflict 或自定义码）
  - `[DB]` 5 次 `UPDATE` 的 `affected_rows`：**1 个 = 1，4 个 = 0**
  - `[DB]` 状态字段最终为预期目标，**不出现中间状态**
  - `[DB]` 状态流水表恰好新增 1 条
  - `[日志]` 4 条乐观锁失败日志清晰
- 步骤 3（50 并发）：
  - 仍仅 1 条成功，其余 49 条 `affected_rows = 0`
  - 数据库无死锁告警 / 长事务告警 / CPU 飙升
- 步骤 4（不同目标状态并发）：
  - 假设 5 个并发分别想改为 B / C / D / E / F
  - 仅 1 个成功，最终状态确定（按 DB 调度顺序）
  - 失败的 4 个返回明确错误，不能让客户端误以为成功

**注意事项**
- ⚠️ 并发用例**必须**用 `CountDownLatch` 或压测工具，串行调用不算并发
- ⚠️ 验证 `affected_rows` 时，建议在测试用例中开启 SQL 日志直接抓 `UPDATE` 影响行数
- ⚠️ 若 DB 隔离级别为 `READ COMMITTED` 与 `REPEATABLE READ` 行为可能不同，需明确生产环境隔离级别

---

### 2.4 非法逆向状态更新

**适用场景**
- ✅ 状态机有明确的流转方向（如 `PENDING → PAID → SHIPPED`，不允许逆向）

**测试方法**
- 准备记录 `status = SHIPPED`
- 尝试把状态改回 `PAID` 或 `PENDING`（携带原状态 `SHIPPED`，目标 `PENDING`）
- 遍历状态机所有非法流转路径

**验证点**
- `[接口]` 返回 `400` / 业务错误 + 文案"状态不允许逆向流转"
- `[DB]` `affected_rows = 0`
- `[DB]` 状态字段保持为 `SHIPPED`，不被改回
- `[DB]` 流水表不新增逆向记录

**注意事项**
- ⚠️ 状态机的合法/非法流转矩阵需在 PRD 显式给出，测试时**遍历**矩阵而非凭直觉
- ⚠️ 推荐用代码层 + DB 层双重校验：代码层校验流转规则，DB 层 SQL 仅作为兜底

---

### 2.5 终态不可逆

**适用场景**
- ✅ 业务存在最终状态（已完成、已取消、已退款、已删除）

**测试方法**
- 把记录推进到终态（如 `COMPLETED` / `CANCELLED` / `REFUNDED`）
- 尝试发起任何修改：
  - 改状态为其他值
  - 改业务字段（金额、地址）
  - 撤销 / 回退
  - 删除（软/硬）

**验证点**
- `[接口]` 返回错误（按设计 `400` / `409`）+ 文案"终态记录不可修改"
- `[DB]` `affected_rows = 0`，所有字段（不仅状态）不变
- `[DB]` 流水表不新增任何记录
- `[日志]` 记录终态保护拦截日志（可用于后续风控分析）

**注意事项**
- ⚠️ 终态保护要覆盖所有字段，不仅状态字段——某些团队仅校验状态变更，但允许改地址/金额，会出现"已完成订单的地址被悄悄改"
- ⚠️ 软删除场景下需明确"删除即终态"，被删除记录的任何字段都不能被读取/修改

---

### 2.6 状态含义唯一性

**适用场景**
- ✅ 系统包含多个状态，需验证每个状态的业务含义不重叠
- ✅ 历史扩展过程中可能出现"状态污染"（同一个枚举值被多个业务复用）

**测试方法**
- 遍历状态机的**每一个**状态值
- 对每个状态：
  - 查询该状态下的业务行为（哪些操作允许、哪些禁止）
  - 验证关联接口（如详情接口、列表过滤）对该状态的处理一致

**验证点**
- 每个状态对应**唯一**的业务行为集合
- 关联接口（详情、列表、搜索、统计）对同一状态的处理一致：
  - 详情接口返回的状态文案 = 列表接口返回的状态文案 = 报表接口的状态分类
- `[DB]` 状态字段值与代码常量、文档定义**三方一致**

**注意事项**
- ⚠️ 历史系统常出现"状态 = 5 在 A 业务表示已发货，在 B 业务表示已退款"的污染——必须梳理
- ⚠️ 状态新增时需评估对所有关联接口的影响，避免"新增了状态但报表系统不识别"

---

## 验证手册：如何执行验证 + 验证点设计 + 示例

> 幂等性验证的两条铁律：①必须查 `[DB]` 数据，不能只信接口；②并发必须真并发，不能串行模拟。

### 一、验证手段

#### 1. `COUNT(*)` 验证流水幂等

**手段**：用业务键（订单号 / 幂等键）查表，验证记录数。

```python
def assert_record_count(db, biz_id, expected_count, msg):
    count = db.execute(
        "SELECT COUNT(*) FROM t_order WHERE biz_id=%s", (biz_id,)
    ).fetchone()[0]
    ua.assert_equal(expected_count, count, f"[DB] {msg}")
```

#### 2. `affected_rows` 验证状态幂等

**手段**：捕获 `UPDATE` 语句返回的影响行数，是状态幂等的**唯一可信证据**。

```python
# 方案 A：测试代码中模拟同一条 SQL，比对 affected_rows
def update_with_optimistic_lock(db, order_id, expected_status, new_status):
    cursor = db.cursor()
    cursor.execute(
        "UPDATE t_order SET status=%s WHERE id=%s AND status=%s",
        (new_status, order_id, expected_status)
    )
    return cursor.rowcount  # 这就是 affected_rows

# 方案 B：通过服务暴露的指标/日志读取（业务接口需埋点）
def fetch_affected_rows_from_log(log_collector, trace_id):
    log = log_collector.fetch(trace_id=trace_id, contains="UPDATE.*affected").last()
    return int(re.search(r"affected=(\d+)", log).group(1))
```

#### 3. 真并发执行

```python
def run_concurrent(fn, n=10):
    """用 Barrier 让 n 个线程严格同时启动"""
    barrier = threading.Barrier(n)
    results = [None] * n
    def wrapped(i):
        barrier.wait()  # 关键：所有线程在此对齐
        results[i] = fn(i)
    threads = [threading.Thread(target=wrapped, args=(i,)) for i in range(n)]
    for t in threads: t.start()
    for t in threads: t.join()
    return results
```

### 二、验证点设计模板

#### 模板 1：流水幂等核心场景验证

```python
def test_idempotency_key_blocks_duplicate(db, redis_client):
    idem = "idem-" + uuid.uuid4().hex
    payload = {"idempotency_key": idem, "biz_id": "T001", "amount": 100}

    # 重复 5 次相同请求
    responses = [api.create_order(**payload) for _ in range(5)]

    # [接口] 5 次都成功（或首次成功 + 4 次"已处理"标识，按业务约定）
    for res in responses:
        ua.assert_equal(200, res["status_code"], "[接口] 重复请求都应有合理响应")
    # 5 次响应的业务数据应完全一致（同一个 order_id）
    order_ids = {res["body"]["order_id"] for res in responses}
    ua.assert_equal(1, len(order_ids), "[接口] 多次重试应返回同一 order_id")

    # [DB] 主表恰好 1 条
    assert_record_count(db, "T001", 1, "重复幂等应只产生 1 条主表记录")
    # [DB] 流水表恰好 1 条
    flow_count = db.execute("SELECT COUNT(*) FROM t_order_flow WHERE biz_id='T001'").fetchone()[0]
    ua.assert_equal(1, flow_count, "[DB] 流水表也应恰好 1 条")
    # [缓存] 幂等 key 在 TTL 内
    ua.assert_is_not_none(redis_client.get(f"idempotency:{idem}"), "[缓存] 幂等 key 应存在")

def test_same_key_different_payload_rejected(db):
    idem = "idem-" + uuid.uuid4().hex
    api.create_order(idempotency_key=idem, biz_id="T001", amount=100)
    # 同 key 不同金额（典型客户端 bug）
    res = api.create_order(idempotency_key=idem, biz_id="T001", amount=99999)
    ua.assert_equal(409, res["status_code"], "[接口] 幂等键复用但参数不同必须拒绝")
    ua.assert_in("幂等键参数不一致", res["body"]["msg"], "[接口] 错误文案应明确原因")
    # [DB] 原记录金额未被覆盖
    row = db.execute("SELECT amount FROM t_order WHERE biz_id='T001'").fetchone()
    ua.assert_equal(Decimal("100"), row["amount"], "[DB] 原记录金额必须不变")
```

#### 模板 2：状态幂等并发验证（affected_rows 锚点）

```python
def test_concurrent_status_update_optimistic_lock(db):
    order_id = db.seed_order(status="PENDING")["id"]

    def approve(_):
        return api.approve_order(order_id=order_id, expected_status="PENDING")

    # 10 个线程同时审批同一订单
    responses = run_concurrent(approve, n=10)

    # [接口] 仅 1 个成功
    success = [r for r in responses if r["status_code"] == 200]
    failed = [r for r in responses if r["status_code"] != 200]
    ua.assert_equal(1, len(success), "[接口] 并发审批仅 1 个成功")
    ua.assert_equal(9, len(failed), "[接口] 其余 9 个返回冲突错误")
    for r in failed:
        ua.assert_equal(409, r["status_code"], "[接口] 失败响应应为 409")

    # [DB] 状态字段最终为 APPROVED
    row = db.execute("SELECT status FROM t_order WHERE id=%s", (order_id,)).fetchone()
    ua.assert_equal("APPROVED", row["status"], "[DB] 最终状态正确")

    # [DB] 流水表仅 1 条审批记录（核心：affected_rows 视角）
    flow_count = db.execute(
        "SELECT COUNT(*) FROM t_order_flow WHERE order_id=%s AND action='APPROVE'",
        (order_id,)
    ).fetchone()[0]
    ua.assert_equal(1, flow_count, "[DB] 流水仅 1 条，证明 9 个并发 affected_rows=0 被拦截")
```

#### 模板 3：业务失败重试幂等

```python
def test_failed_then_retry_with_same_key(db, monkeypatch):
    idem = "idem-" + uuid.uuid4().hex
    # 第一次：mock 下游异常
    monkeypatch.setattr("downstream.client.call", lambda *a, **kw: raise_(TimeoutError()))
    res1 = api.create_order(idempotency_key=idem, biz_id="R001", amount=50)
    ua.assert_equal(503, res1["status_code"], "[接口] 第一次因下游故障失败")
    assert_record_count(db, "R001", 0, "[DB] 失败时主表不应有记录")
    # 幂等记录应处于 PROCESSING 或被回滚（不能是 SUCCESS）
    idem_status = db.execute(
        "SELECT status FROM t_idempotency WHERE key=%s", (idem,)
    ).fetchone()
    ua.assert_in(
        idem_status["status"] if idem_status else None,
        [None, "PROCESSING", "FAILED"],
        "[DB] 失败的幂等记录不能误标为 SUCCESS"
    )

    # 恢复下游，重试
    monkeypatch.undo()
    res2 = api.create_order(idempotency_key=idem, biz_id="R001", amount=50)
    ua.assert_equal(200, res2["status_code"], "[接口] 重试应成功")
    assert_record_count(db, "R001", 1, "[DB] 重试成功后主表恰好 1 条")
```

### 三、关联副作用核对清单

主表幂等 ≠ 全局幂等。每个写操作都需配对验证以下副作用各自的幂等性：

| 副作用 | 验证点 | 数据源 |
|--------|--------|-------|
| 主表 | `COUNT(*) WHERE 业务键 = X` 应为 1 | `[DB]` |
| 流水表 | 与主表同步，1 次操作产生 1 条流水 | `[DB]` |
| 库存扣减 | 商品库存仅扣减 1 次（重复请求不扣） | `[DB]` |
| 消息发送 | MQ 消息仅发出 1 条（消费端按消息 ID 再幂等） | MQ 控制台 / `[日志]` |
| 缓存写入 | Redis key 仅 set 1 次 | `[缓存]` |
| 第三方调用 | 支付/短信/外部 API 仅调 1 次（含网关侧账单） | 第三方 mock 计数 / `[日志]` |

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **幂等用例必须验证 `[DB]` 层数据**（`COUNT(*)` / `affected_rows` / 状态字段），不只看接口响应
3. **并发幂等用例并发度 ≥ 5**，使用 `CountDownLatch` / `Barrier` / 压测工具，避免串行伪并发
4. **状态幂等以 `affected_rows` 为锚点**，不要用 "UPDATE 后再 SELECT" 二段验证（存在 race condition）
5. **关联副作用必须独立校验**：消息、库存、流水、缓存——主表幂等 ≠ 全局幂等
6. **每条验证点必须标注数据源** `[接口]` / `[DB]` / `[日志]` / `[缓存]`
7. **失败场景必须验幂等记录状态**——失败标 SUCCESS 是最常见的幂等 bug
