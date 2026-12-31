# Workflow Trace 的 Auth 兼容性计划和隔离联验手册

**状态为待评审、未执行。** 本文配套[实施提案](../specs/AUTH_WORKFLOW_TRACE_ACCESS_V1.md)，不授予实现、生产 canary、共享升级或实际账号操作权限。以下入口有些尚待实现，不能把计划当成现有命令或验收报告。

## 1. 执行边界

```text
TASK_ID = AUTH_WORKFLOW_TRACE_ACCESS_V1
TARGET_REPOSITORY = mayf3/auth-service
BASE_HEAD = a6d09ab5f2736262adbb74d4c92bb10affbbc9bb
PRIMARY_AUTHORITY = AUTH_WORKFLOW_TRACE_ACCESS_V1 (proposed)
AUTHORITY_ACTION = AMEND
PLAN_LEVEL = EXEC_PLAN
ASSURANCE_LEVEL = CONTROLLED
RUNBOOK_ID = AWTA-ISOLATED-01
```

本次协调者委托只允许在 `docs/workflow-trace-auth-v1` 修订提案、记录依据和本地交付。检查完成后停，独立评审引用精确提交。后续实施须在对应 accepted 主线重新 PREFLIGHT。受控执行前记录已授权任务编号、精确四仓版本与制品、具名执行者和独立验证者、环境、可执行窗口及单次尝试编号。联验只允许创建本次独占的临时进程、目录、测试密钥和合成库，禁止读取共享配置、访问共享监听、真实账号、生产库、生产凭据或变更系统信任。目标漂移、权限不清、输入外泄、核对失败或超时即停止。变更结果不明只读查原操作，不换号重做。

## 2. 阶段一 · 增量源码和冻结

实现前固定原版和 accepted 实施基线。以下是 2026-12-26 UTC 对 Git 对象的只读重算，不是已运行制品证据。

| 源提交 | 版本及行数 | sourceBundleDigest | runtimeDigest |
|---|---|---|---|
| `661b121a1ca7c43166c58ab7e806912a28b4255b` | 1.16.0 / 16 | `eff818000b4119ab5cc299e09ed5dea1f04a79f5f4d649e5c19cdac74c4b6a5e` | `26feb685f8c8e13d5ea2fa2d0390d2b5b33b41a15db79b54a43ec053ac07fa6d` |
| `a6d09ab5f2736262adbb74d4c92bb10affbbc9bb` | 1.17.0 / 17 | `6439d7216ca224accabf842db91dee718617c6702db69dbccc34fd4fbb12c7c4` | `65682218cdc41362d058930fd8dc72ee0bf4db9e6a3ec1c72ad68b0c1c0bf9d9` |

复核时由 `git ls-tree -r --name-only <sha>:contract-bundles/minimal-auth-v1` 枚举路径并排序，`git show <sha>:contract-bundles/minimal-auth-v1/<path>` 取原字节。按 [原生成器](../../scripts/prepare-minimal-auth-v1.mjs) 将相对路径、NUL、内容、NUL 顺次送入 SHA-256。依次构造 `formatVersion=1,contractVersion,reviewedSourceGitCommit,sourceBundleDigest,manifest,audienceRegistry`，用现有 JSON.stringify 算运行摘要。不可用 WTI/1 的 JCS 替换旧生成器。逐行比对 1.16→1.17→1.18，禁止修改已冻结历史提交。1.18 只追加 Trace，先独立审查 draft 提交，再引用该 SHA 冻结并复核运行摘要。若版本有其他占用、既有冻结条件不满足或差异越界，返回预检。

在无 .env、无继承业务凭据的独立工作树，使用锁文件和固定 Node、npm、Prisma 及 PostgreSQL 16 工具版本。以下命令分阶段执行，失败即停。

```sh
npm ci
./node_modules/.bin/prisma generate --schema prisma/schema.prisma
npm run contract:v1:candidate
```

上方单文件命令仅用于原历史版本。按 CTR-ACT-007 分片后的版本在仓库根目录执行 `./node_modules/.bin/prisma generate`，显式选择时使用 `--schema prisma`。两种方式都校验同一清册。

只有完成本版源评审和冻结后才执行下一段。draft 仅供校验，禁止送入实进程加载器。三版在各自目录分别执行本版适用的存量用例，另对 1.18 增加 Trace 专项。旧构建范围内核对 1.17 受限账户的注册、发放、确认、撤权，1.18 拒收旧确认，原业务控制不变。

```sh
npm run contract:v1:prepare
./node_modules/.bin/tsc -p tsconfig.json --noEmit
npm run test:contract-v1
```

## 3. 阶段二 · 真实 PostgreSQL 和迁移

由测试启动器在受保护的新目录中创建临时集群，目录 0700，文件 0600，非 root 运行。拒绝既有 PGDATA、外来 DATABASE_URL、应用 .env、非回环地址和默认业务端口。使用 `initdb`、`pg_ctl`、`createdb`、`psql -X -v ON_ERROR_STOP=1`，独占数据目录、私有 socket 及临时端口，回环连接使用本次专用认证。隔离初始化角色、迁移写角色与只读签发角色。所有连接在写前核验本次数据库名、OID、角色、地址、端口和受控进程身份，不能靠名称前缀推断。

按 [真实迁移测试](../../tests/oauth/owner-inquiry-v1.test.ts#L70) 的最小前驱形状，仅在空的临时库执行 `CREATE TABLE users (id UUID PRIMARY KEY)`。按以下顺序逐个传入 `prisma/migrations/<目录>/migration.sql`。这是 Auth 相关子集，不模拟全量生产迁移。空库缺少早期 OkrRole、users 及业务行，不能直接运行全历史 migrate deploy。db push 也不能提供此处必需的 SQL 审计触发器。

```text
20260714000001_add_machine_principal_client
20260718000100_minimal_auth_v1_additive
20260721000100_add_external_ref_idempotent
20260721000300_add_request_digest
20260820000100_allow_ownerless_agent_principal
202609140001_canonical_identity_foundation
```

分别在两份临时库中预置原 1.15 的 `svc-workflow` AGENT 单主体行。用 1.16 的 `661b121…` 原版 `20261219000100_svc_workflow_accept_service_principal` 复现 version=2 错误，证明 V1 拒绝签发，再执行基线的 `20261219000200_svc_workflow_repair_version_1` 恢复 version=1。另一份库按基线的 00100 修正版和 00200 执行，期望始终为 1。两者均应只接受 agent、service，且原 scope 不变。实际联验使用核对通过的隔离库，禁止修改旧 SQL、修复共享行或改写 Prisma 历史。

按本版注册表核对原受测项。旧版专属注册用例在原测试库按原合同独立完成。运行新增的固定提交专用离线工具，次序为识别环境、只读计划、独立核对、单次执行、只读回执。每一步核对签发路径已隔离和披露出口已关闭。先核实未建行不能签发，再登记 Trace 空授权行，拒绝同名冲突，检查既有投影未改变。每个客户单独执行 grant 审批及迁移，错误摘要、版本冲突、审计失败和同号异参不得提交。抽查不可变审计触发器、约束和非目标表权限。夹具直接构造仅限前驱和测试主体，不得直接插入 Trace 注册、grant 或伪造停发凭证。

## 4. 阶段三 · 最小真实服务联验

下表适用于无前置依赖的最小工作流。身份、实际工作流定义和本地角色由各自的受信初始化流程建立并相互核对。每个用途独立客户。单任务最少四个合成 AGENT、五个客户。双任务与低权负例增加两名合成主体和两个客户。各名为用例代号，不是运行时 ID。Svc 本地权限独立建证，Auth 不保存这些业务角色。

| 合成主体与客户 | audience | 精确 scope | 用途 |
|---|---|---|---|
| A.trace / `reader` | workflow-trace | `trace.causal.read trace.inspect trace.payload.read trace.session.full` | 本域 Owner 的 FULL 读取 |
| A.source / `source` | svc-workflow | `workflow.read` | 同一 A 按独立来源许可核验 Svc |
| B.create / `creator` | svc-workflow | `workflow.execute` | 同域已启用成员创建实例 |
| C.handle / `assignee` | svc-workflow | `workflow.execute` | 实际 TASK 办理人提交操作 |
| D.dispatch / `scheduler` | svc-workflow | `workflow.read` | 独立的 GLOBAL_SCHEDULER_READ 绑定，仅查派发意图 |
| E.handle / `assignee2` | svc-workflow | `workflow.execute` | 第二个独立 TASK 的办理人，不能使用 C 的身份 |
| F.summary / `inspector` | workflow-trace | `trace.inspect` | 低权限负例，无 FULL 或来源授权 |

双任务全路径中，C、E 各自需要读取 current-task-input 时在各自审批的集合中加 `workflow.read`。D 实际执行 wake/ack 时在审批集合中加 `workflow.execute`。两项齐备的 grant 按 `workflow.execute workflow.read` 记录。每次取票仍申请该操作所需最小集合。默认不给 admin、export、OBO 或任何历史审计。导出、SERVICE、人类绑定、错误主体和不当授权负例放在独立测试阶段。禁用不符合原服务约束的路径，不能调整真实服务的访问判定来迎合测试。

- 用库内新 UUID、与合成 Core Definition 一一对应的规范 agentId 和 active 状态创建测试主体。按 CTR-CIF-005 仅在夹具中写入相应 canonical 生命周期及测试依据，验证正反向一致。每客户使用独立 UUID、唯一公开 `mc_` 加 24 个无填充 base64url 字符的 clientId、空 allowedResources/allowedScopes、无代理。用 [generateClientSecret / hashClientSecret](../../src/lib/oauth/secret.ts) 创建专属凭据与 verifier。数据库只存 verifier。单次向指定 Broker 或业务执行进程交付，不能通过 stdout、命令行或报告传密钥。A 的两张票必须同 sub 和 agent_id、不同 client_id 和 aud。
- 待实现的入口为 `node --import tsx tests/isolated/workflow-trace-auth-v1.ts`。由联验父进程启动，缺受控输入立即退出。父进程为受控测试协调者，绑定本次执行清单、各客户独立接收端、脱敏就绪通知、关闭与清理的控制通道。显式继承的一次性私有管道 fd 3 仅向该协调者写一条 JSON 行并关闭。完整用例形状为 `{origin,caFile,jwksUrl,issuer,clients:{reader,source,creator,assignee,scheduler,assignee2,inspector}}`，每个值为 `{agentId,principalId,clientId,secret}`。前五项用于最小单任务，其余两项仅用于对应扩展用例。caFile 仅指向本次公开 CA，jwksUrl 必须为同 origin 下的固定路径。父进程作为唯一测试保管边界按用途交付，不捕获或转录 fd 3，不允许工作流进程取得其他主体的凭据，不允许管道降级为日志或磁盘文件。写失败、接收未确认时先隔离，禁止第二次发送。不得在查找失败时自动连接本机 Auth 或数据库。
- Auth 子进程导入应用前清空外部业务配置，固定 `NODE_ENV=test`、`AUTH_CONTRACT_MODE=v1`、`JWT_ISSUER=auth-service`，显式设置受测库 DATABASE_URL、仅本次的 JWT_SECRET、独立 JWT_KID 和 JWT_PRIVATE_KEY_FILE。采用临时 PKCS#8 RSA 签名密钥，至少 2048 位。禁止继承 JWT_PRIVATE_KEY、历史公钥和外部信任。测试只能固定为 V1，不能提供协议切换或双协议发布制品。
- 运行 `initializeAuthContract('v1')`、`initializeV1TokenIssuer()`，检查官方生成快照，挂载真实 [oauthRouter](../../src/routes/oauth.ts) 和 [wellKnownRouter](../../src/routes/well-known.ts)，沿用表单解析、错误映射、no-store 和限流。只允许当前隔离进程受信监听的 direct 路径，禁止注入假签发函数。用本地 TLS 1.3 绑定 `127.0.0.1` 独占临时端口，证书仅含该 IP，消费者单独固定本次 CA 和 exact origin。拒绝跳转、明文、系统安装 CA、其他受众及通用管理接口。禁止占用 4001、14431 或复用 Owner Inquiry 通道。
- 就绪证据包括实际 PID、源和运行摘要、隔离库指纹、HTTPS origin、CA 公开指纹与 JWKS 可读性。各接收方经同一 origin 的 `POST /oauth/token` 实取 direct 票，按 `GET /.well-known/jwks.json` 本地验签。验证真实拒绝、三仓收件、单 ID 读取、不可越权和早停。不得预签或替代 Svc 的权限。区分测试进程通过、全量服务启动和生产发行。

### 可选扩展 · 外部接收端联验

仅在批准的隔离用例需要验证 Forum 或 KICK 出站义务时，按启用项追加下列合成 AGENT 和专用客户。原七个客户及其授权不变。未选的客户不创建、不传递。该实例若实际产生相关义务，缺少对应处置证据不能签为完整。这里的接收端只证明本次隔离处置，不证明真实论坛发帖、生产 Core 接单、任务执行或 WTI 对端交接。

| 新增合成主体与客户 | audience | 精确 scope | 唯一接收端 |
|---|---|---|---|
| G.forum / `forum` | svc-forum | `forum.read forum.write` | 隔离 Forum 接收端的线程查找、建帖与回复 |
| H.kick / `kick` | svc-workflow | `workflow.execute` | 隔离 KICK 接收端的 `POST /workflow-execution/kicks` |

1. 按[注册表](../../contract-bundles/minimal-auth-v1/audience-registry.json)和 [CTR-FMG-002](../specs/AUTH_SERVICE_FORUM_MODERATOR_GRANT_SUPPLY_V1.md) 核对本次冻结运行快照。在真实临时库经批准的测试迁移登记缺少的既有受众，逐字段核对已存在行，不改变受众或扩大任何既有 grant。独立审批每个新客户的唯一完整 grant，按本节的合成身份及凭据流程创建，在同一受控事务写入版本 1 的精确授权与审计并只读复核。禁用旧数组回填、默认授权及生产供应脚本。注册表含 `forum.moderate` 不授予该权限。禁止 Trace、OBO、管理员权限及与其他客户共用主体。
2. 在原 fd 3 的同一条消息中仅向 `clients` 追加所选的 `forum` 或 `kick`，值沿用原四字段。协调者分别向 Svc 对应受信发送器一次性交付，接收端仅持验证所需的公有信息。真实发送器用独立 Basic 凭据请求同一隔离 Auth 的 [V1 direct 签发](../../src/lib/oauth/v1/direct.ts)，各自绑定上表的 resource 和 scope。KICK 须显式指定 `svc-workflow`，拒绝默认 `scheduler` 与 `workflow.execute` 的无效组合。禁止复用调度员、Owner Wake、静态票、伪造签发者或共享令牌缓存。
3. OAuth、JWKS 和两个单独固定的本机 HTTPS 接收端均按本节的专用 TLS 和身份校验要求运行。若发送器当前只支持明文，等待隔离专用 HTTPS 配置就绪，禁止放宽原生产校验。两端分别用本次 JWKS 核对 RS256、kid、issuer、时间、票种、精确受众、scope、AGENT、sub、agent_id、client_id 及原批准动作。发错端、同受众错客户、未授权路径、增权、信任错误或明文降级均不得完成处置。对照脱敏签发审计、发送尝试、接收端持久处置记录与确切回执，分辨请求、处理、确认和未知。失联或未启用不补发成功证据。按阶段四一并停发、清理和复核。

## 5. 阶段四 · 停发、清理及独立复验

| 验收 | 必需证据 | 失败处置 |
|---|---|---|
| ACC-AWTA-001、002、008 | 三版摘要、旧对照矩阵、独立注册迁移、拒绝未知 ingress、签发和 JWKS 结果 | 停在原版，不改旧回执 |
| ACC-AWTA-003、005、009 | 两次实际放行与真实接收记录、错误主体及同服务跨用户负例、独立字节对照 | 停止受影响域，无高权回退 |
| ACC-AWTA-004、006、007 | 并发迁移审计、旧票尚有效时的出口关闭、断连与恢复证据、假签 FENCE、替换计划及过期重放拒绝，撤后拒绝和过界后新票 | 持续关闭，只读查原回执 |

在发片之前暂停出口并撤销 A.trace。拒绝未交付缓冲、重取和最终签收。取得真实关闭确认后，隔离旧签发者和在途签发，再执行专用前向撤权。核对原 grant 消失、其他客户不变、直接取新票拒绝。仅在受控重开用例中证明旧票隔离和新授权代，不以缩短测试 TTL 代替真实截止。若失败或状态未知，保持出口关闭，核对原回执。仅停止本次确证拥有的进程，关闭连接、撤销夹具授权、清除私有目录和临时库。遇目标不明时隔离，不执行猜测性清理。

独立验证者记录 mandate ID、runbook ID、执行者、四仓 SHA、环境与构建、起止时间、尝试、前后状态引用、差异、停止或补偿、无敏感信息检查、进程与临时数据清理结果。证据与实际版本不符、未知结果、清理不明或任一反例失败均不得宣布联验通过。所有检查完成即结束，禁止自动进入生产。

## 仅供隔离实栈的精确受派人解析

本节是对实施基线 `852b7c360f8caf506cf5168899023289d5db1c03` 的非规范测试补充。仅适用于 Root 受托组织的本轮合成 WEC 派发联验。执行依据为 [CTR-AWTA-009](../specs/AUTH_WORKFLOW_TRACE_ACCESS_V1.md#ctr-awta-009--真实-auth-的隔离联验边界) 和 [EAPR V2](../specs/AUTH_SERVICE_EXACT_AGENT_PRINCIPAL_RESOLUTION_V2.md) 的 ACC-EAPR-001 至 004 隔离签发和关系夹具。现有 [1.18 正例](../../contract-bundles/minimal-auth-v1/fixtures/positive-token-fixtures.json) 已覆盖该独立 audience 的合成机器身份。不得将本次临时数据用于正式 Grant 供应或恢复。CTR-EAPR-005 仅允许既有受控 HR 客户的正式元组，CTR-EAPR-007 的生产门槛保持不变。

| 一次性保管字段 | 合成主体 | 注册 audience | 精确 scope | 唯一用途 |
|---|---|---|---|---|
| `clients.admission` | 独立 SERVICE | identity-directory 和 agent-directory 分别请票 | 分别为 `auth.directory.read` 和 `agent.directory.read` | Svc 在指派前核验身份和定义 |
| `clients.resolver` | 与 D.dispatch 共用合成 AGENT，另建独立客户和凭据 | agent-principal-resolution | `auth.agent.resolve` | WEC 受信父进程精确解析受派人 |

1. 在本次单次 `start` 省略 `resolver` 时仍为十客户模式，精确路由和该 audience 均关闭。仅在派发联验加入 `"resolver":true`。受控引导针对尚未监听的空库创建第十一项，仅持本用途测试授权。核对独立回读、空 legacy 数组和初始变更审计。任何绑定或库归属不明时停止。
2. 通过原 fd 3 一次性交付，客户值为 `{agentId,principalId,clientId,secret}`。解析客户只交 WEC 受信父进程，禁止转交 Svc、工具、子进程模型或读取器。通过 `origin` 原有 direct 接口请票。只读目录进程只持公钥，使用 `directoryOrigin` 和该次 CA，经 TLS 调用 `GET /api/v1/agent-principals/{principalId}/agent`，成功只返回 `{principalId,agentId}`。仍由 Core 独立核验本轮 Definition 和实际可投递性。
3. 每次对准干净提交执行一轮 `node --import tsx --test tests/isolated/trace-control.test.ts`，检查双受派人、失败类型、授权隔离、停发、清理与无泄漏。遇未知提交、身份冲突、跨用途放行或不明清理立即停止，按上节保全最小证据。重新测试需独立新库和新信任，禁止重新使用本次材料。
