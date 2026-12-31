---
spec_id: AUTH_SERVICE_V1_CUT_RUNTIME_V1
status: accepted
accepted_by: "Codex Root as explicitly delegated auth-service maintainer for activation contracts and source only"
accepted_at: "2026-12-31T06:57:17+00:00"
accepted_proposal_head: 2d5d97068e8a6d4d3e6a900663dec3edada17f67
accepted_proposal_sha256: 08ea8ffe22f7cfaecea823a4539f4be21bed2f86889b9ecc923f1f892439ae27
acceptance_base: 427f8479f04ba9213dd4ae07ee8876a675476eea
independent_review: "Codex harness_current PASS on the proposal. No activation record, release, grant, migration or switch."
independent_review_sha256: e706a08f07a50d8f75e211a5074e5a846c3883299f92a3c7f5b4f84500dfc240
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - V1-only Cut Artifact and bounded read-only known-client resolution
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V6
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
  - AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1
  - AUTH_SERVICE_AGENTCORE_IDENTITY_RESOLUTION_V1
  - AUTH_SERVICE_CANONICAL_IDENTITY_FOUNDATION_V1
  - AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4
  - AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V4
  - AUTH_WORKFLOW_TRACE_ACCESS_V1
external_authorities:
  - repository: mayf3/dsh-agent-core
    authority_id: AGENT_CORE_AGENT_CREDENTIAL_PROVISIONING_V1
    revision: d10f56ea51023938b634b12530522c2662fc6d96
    relation: interoperates_with
supersedes: []
superseded_by: null
owners: [mayf3]
---

# Auth 单协议制品与已知客户只读核对

## 1. Goal

从已审源码得到一个只运行 V1 的可核验制品。让单独获准的调用方在任何创建或本地写入前核对已保存的公开客户 ID。能区分错绑和资料不可得，整个查询不改变身份、授权和凭据。

## 2. Scope and non-goals

本案只管 Auth 的独立构建、加载、路由、隔离资格和 State F 查询。允许在接受后新增构建目标、专用启动入口、配置验证、纯 V1 模块、精确读取、离线清单核验和隔离测试。既有共享进程、旧版配对装配和其他仓保持原样。不得改动冻结合同、库结构、客户、受众、scope、JWT、授予、旧接口含义、签收方式或业务权限。禁止借此执行真实迁移、轮换、恢复、业务签发或生产操作。所有此类动作须另获执行许可。

## 3. Authority and dependencies

NEW / EXEC_PLAN / CONTROLLED，先文档。基线 B 为 mayf3/auth-service 的 `427f8479f04ba9213dd4ae07ee8876a675476eea`。本案及以下两份同批新规须绑定同一最终版本，独立评审、授权接受、共同进入实施基线后，才可另行开展实现。任何一份缺失或冲突都阻断依赖项。

- [主规范](AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1.md) 的 CTR-ACT-001 至 008 管批次、资格、顺序和唯一记录。[WTI 入口规范](AUTH_SERVICE_WORKFLOW_TRACE_INGRESS_V1.md) 的 CTR-WTIIN-001 至 008 管专用监听、停发和关闭证明。本案不替代入口规范，也不授予访问。
- [MAF V6](../contracts/minimal-auth-v6/MINIMAL_AUTH_FOUNDATION_V6.md) 按固定原件逐级承接 V5 至 V2。沿用 [V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md) CTR-MAFV2-002、003、004、010、011 及 [V1 一致性](../contracts/minimal-auth-v1/conformance.md)。V0 原生产责任、历史 1.3.0 冻结事实与九门原次序不变。V3 至 V6 对旧版的一次性例外不得扩用。
- 保留 [外部引用发现](AUTH_SERVICE_AGENTCORE_IDENTITY_RESOLUTION_V1.md) CTR-RES-001、002、008 至 010、[身份基础](AUTH_SERVICE_CANONICAL_IDENTITY_FOUNDATION_V1.md) CTR-CIF-001、003 至 006、[Stage W V2](AUTH_SERVICE_AGENTCORE_CANARY_GRANT_SUPPLY_STAGE_W_EXECUTION_V2.md) 的公开 ID 字符集。后者只作格式核对，不引用供应权限。
- 固定 Core 文档 `docs/specs/AGENT_CORE_AGENT_CREDENTIAL_PROVISIONING_V1.md` 的 C.4、D 状态机与 D.7.3。以 D.7.3 为序。Phase B 是目标模型，调用侧实现和启用须依 Core 自身权威另证。只读结果不能代替 Core 的定义存在性、凭据有效性或业务决定。

## 4. Current State

STATE-CUT-001 · 2026-12-31 UTC 只读核对 B 的 Git 对象。现有默认发行仍携带旧协议和多模式入口。按已知公开客户 ID 的新路由、独立制品及配套就绪均未获证明。依据 OBS-CUT-001 至 003，不推断部署状态。

## 5. Observations

以下均在上述时点以 B 的 `git show` 和 `git ls-tree` 核对，限源码及合同包。

- OBS-CUT-001 · `package.json:7–8`、`tsconfig.json:17–18`、`Dockerfile:20–35` 打入整个编译目录。`src/server.ts:139–176` 同时挂载旧登录、服务和管理路由。`src/routes/oauth.ts:29–30,155–165,287–291` 引入旧签发、交换与影子执行。`src/config/env.ts:12–39,90–93` 仍读取模式和旧签名配置。
- OBS-CUT-002 · `src/routes/idempotent.ts:77–110,114–175` 实现外部引用发现与创建。`tests/oauth/identity-resolution-v1.test.ts:716–731` 排除在该模块增设已知 ID 路由。`prisma/schema.prisma:108–149` 将内部 UUID、公开客户 ID、主体和外部引用分别持久化。`src/lib/oauth/v1/idempotent.ts:526–538,612–616` 生成公开 ID。
- OBS-CUT-003 · `src/lib/oauth/v1/contract.ts:94–125` 核对 1.18.0，仍接受其他版本。`scripts/assemble-precut-auth.mjs:13–16,90–146` 固定另一安装投影。`src/lib/oauth/v1/trace-channel.ts:13–24` 的监听绑定限测试。`contract-bundles/minimal-auth-v1/audience-registry.json:64–78` 只给管理受众登记 SERVICE 直接调用及一个管理范围。

## 6. Claims and assumptions

CLM-CUT-001 · SUPPORTED。配置成 V1 无法证明制品只含 V1。按外部引用查到的身份不能证明已保存客户的现状。

CLM-CUT-002 · OPEN_ASSUMPTION。安装方能独立证明制品、调用方、读取目标、访问期限及当前关闭状态。缺一项即不具备对应资格。

## 7. Evidence relations

EVD-CUT-001 · OBS-CUT-001、002、003 SUPPORTS CLM-CUT-001 与 STATE-CUT-001。依据 B 上述文件和固定 Core 文档 D.7.3，仅覆盖静态边界。没有为 CLM-CUT-002 引用现场证据，须按每个目标重新取得。

## 8. Decisions

- DEC-CUT-001 · 提请仓主采用单独的发行入口和双向核对的清单，拒绝复用默认发行或按请求选协议。这样可在不改变现有安装的前提下独立核验候选与整包回退。
- DEC-CUT-002 · 提请仓主将已知客户核对限于独立专用入口、既有管理权限与逐目标批准三者的交集。只返回可判定的关系。通用管理票、调用方自报、模糊发现或缓存都不能证明该关系。

## 9. Contracts

### CTR-CUT-001 · 唯一构建输入与产物

以 CTR-ACT-001 的批次 b 为外部输入。在全新、无旧产物的隔离目录从一个干净 Git 提交构建。另设独立构建目标和唯一 V1-only 启动模块，默认构建和原启动命令不得指向它。预先独立固定构建平台、运行时、编译器、包管理器、锁文件及包完整性、安装脚本、Prisma 客户端与引擎、构建脚本、编译参数、生成输入和输出。缺包、未锁依赖、未申明网络取件或可变标签一律失败。

本批只接受 B 的 `contract-bundles/minimal-auth-v1`，Git 树 `49d1948a200a57f32746a70d75500752d3b9bf7e`。按 B 的 `scripts/prepare-minimal-auth-v1.mjs` 算法从原件独立生成并复核。冻结、版本、来源、manifest、registry、全部 18 行、运行摘要必须逐项通过 B 的 1.18.0 校验，额外拒绝所有其他版本和未知字段。固定值如下。

| 对象 | 精确值 |
|---|---|
| 已审来源 | `c4685f5975f1c61ea7b37940233ab320380a99d4` |
| 源包 SHA-256 | `2142361a805c4f3115e7772bda6b7907842aa37c7f7610162bff449450220f20` |
| 运行载荷 SHA-256 | `ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d` |

独立期望清单须逐项限定制品内的规范相对路径、类型、执行权限、字节数、SHA-256、依赖来源与用途，核对最终归档摘要和展开内容。禁止重复路径、逃逸链接、隐含装载根、额外文件或启动后替换。独立检查源码、编译输出和最终运行解析，覆盖静态与动态导入、条件导出、子进程、原生模块及生成物。无法穷举的执行入口拒绝。实际装载必须在清单内，全部必需项均须可解析并在对应验收分支触发。不能用候选自己列出的文件充当唯一预期。

### CTR-CUT-002 · 纯 V1 依赖与路由

对每条监听逐一固定方法、原始路径、参数、认证器、受众、授权、错误与处理模块。以独立清册对照运行时挂载和实际请求。下表是最大功能范围。各既有路径按原受控入口处理，不能将私有路由发布到公共代理。已有入口沿用 B 中各自已接受的合法请求、失败和审计约束。凡有实际依赖的入口都要纳入，缺原权威或无后继时阻断完整候选。禁止通过恢复退役路径或删掉在役调用方缩小分母。

| 范围 | 纳入与隔离 |
|---|---|
| 公共与真人 | GET `/api/health`、`/.well-known/jwks.json`、`/oauth/authorize`、`/mobile/callback`，GET 和 POST `/oauth/authorize/ui`，POST `/oauth/authorize/authenticate`、`/oauth/token` 的授权码与刷新、`/oauth/logout`、`/oauth/decision-tokens`、`/oauth/decision-confirmations`。保留 PKCE、代理信任、来源限制、会话与重用保护。禁用旧登录及旧通用角色鉴权。 |
| 机器与委托 | `POST /oauth/token` 的机器和委托请求只走纯 V1 direct、exchange 及对应拒绝审计。保留验密、严格授权子集、限流和 RS256 密钥轮换。禁止通过通用路由取得 Trace。 |
| 管理与目录 | 在 `/api/v1/` 下仅保留原 POST `principals`、`clients` 及 GET `principals/by-external-ref`、`clients/by-external-ref`、`agent-principals/:principal_id/agent`、`directory/principals/:principal_id/agent`、`directory/agents/:agent_id/principal`，各自保持原认证与投影。State F 依 CTR-CUT-004 至 006 完全分离。 |
| 专用通道 | 本人签收、Inquiry、Trace 的入口、持有者、保管、用途与撤权分别核验。禁止复用专属监听或信任材料。Trace 只按同批入口规范装配。 |

不得引入 `src/server.ts` 的旧组合、`routes/auth`、`routes/service-registrations`、`routes/users`、`routes/roles`、旧鉴权和轮换中间件、`lib/oauth/service`、`token-issuance`、旧 `token`、旧 `token-exchange` 及其签名链。禁止 HS256 业务签发或校验、影子执行、旧数组授权、按请求回退和兼容窗口。保留 V1 验签所需的独立密钥环。须把运行时必需的受众比对、授权回执读取与离线迁移写入、管理脚本、测试监听和夹具引导物理分开。删去调用但仍带入旧可执行体也失败。

### CTR-CUT-003 · 启动与隔离资格

唯一入口必须在监听前校验装载、环境、授权和保管。显式绑定 b 的环境、目标库身份、迁移清单及校验和、只读检查权限、确切签发者、独立密钥引用、可信时钟、JWKS 标识、监听与对端、来源及限额规则和关闭面。秘密只经受保护的既有保管渠道取得。禁止旧模式变量、旧共享签名秘密、默认数据库、通配监听、测试认证器、未声明预加载或依赖替换。缺项、冲突、变更、验收失败均不得就绪。禁止启动自动迁库、补授、创建凭据或修改旧实例。健康响应不证明端点就绪。

隔离运行必须由独立监督者绑定临时根、全新合成身份、独立证书和数据库、私有回环或受保护传输、唯一进程清册和阻断生产访问的网络与保管边界。只加载隔离信任和显式允许的测试目标，拒绝真实凭据、已有业务库、继承宿主配置或跨域信任。临时库通过正式版本化迁移独立准备，夹具与注入器不随包发行。逐次核对环境和进程，退出后核实套接字、进程和临时保管已关闭。

- `ENGINEERING_SUBSET` 可只构建并运行明确列出的隔离子集，记录缺失功能、实际依赖及拒绝面。仅供开发核对，不满足 CTR-ACT-005 任一步，也不能重标为完整候选。
- `CUT_ARTIFACT` 要求全部在役能力、专用程序、真实依赖及回退证明。第 1 步只证明完整构建及资格。第 2 步运行同一制品，覆盖 V1 一致性第 14、15 节及全部负控。第 3 步须另有固定 SHA Core 真实调用方和全部切换新增调用方联验。各阶段分开记账。通过一条路径不能代替其余阶段。

### CTR-CUT-004 · State F 专用准入

`GET /api/v1/clients/:client_id` 只在切换新增的独立受保护 mTLS 入口提供，入口仅有这一种读取。禁止挂入旧版、公共入口、普通管理路由、配对或 WTI 监听。安装方在监听前固定唯一地址、端口、Host 和调用方清册。双方以 TLS 1.3 核对独立可信根、用途、有效期、吊销状态和唯一预期身份。逐请求核对真实连接及当前代，拒绝早期数据、跳过重新认证的连接恢复、代理转发、自报头或其他通道的身份。不得为此新增受众、范围、凭据或授予。

读取前须同时满足以下条件，任意一项失败不得查询目标。

1. 独立可信安装方为 b 固定精确的调用程序与版本、运行环境、受信对端身份及其公钥指纹、SERVICE 主体 UUID、调用客户公开 ID、用途 State F、唯一目标公开 ID、预期 Agent ID、批准来源、有效窗口和可撤销代次。每个调用程序、对端、服务客户和目标公开 ID 在同一环境同一代只允许一份一致绑定。任何相互冲突的预期身份都拒绝。批准必须能由独立可信来源核验并关联到实际运行进程，默认无许可。禁止由请求提交绑定、通配或继承。目标来自调用侧获准的实际已有记录与定义，不能从待核结果反推。
2. 唯一 Bearer 按原生 V1 direct 正式验证，精确 issuer、RS256、时间、单受众 `svc-auth`、SERVICE、`scope=auth.identity.provision`，不得使用人类、Agent 或代理票。验明票中客户、主体与独立绑定逐项相符，按原管理鉴权约束核对当前活跃状态和所属关系，并确认该客户对应的原管理授予仍有效。不得直接套用会加载整行或回显内部错误的包装器。限定投影，不得加载调用方或目标的凭据列。持有管理票本身不构成获准读取的依据。
3. 服务端从受保护的独立来源先核对绑定真实、在任、未撤、同环境并与路径目标相符。确认授权后才进入目标查询。建立受控在途记录，授权代在读取和提交响应前持续有效。停用先阻止新读并排空或废弃在途，撤权确认后不得再释放。失联、重启、代次倒退、不能证明时效时关闭。禁止从旧缓存自动复开。

### CTR-CUT-005 · 请求与同一快照

在专用入口先校验方法和未解码的原始 origin-form 目标。只准精确前缀 `/api/v1/clients/` 后接一个区分大小写的公开 `MachineClient.clientId`，等于调用方本次重读的 `stored.clientId`。该 ID 的字节串为 ASCII `mc_` 加恰好 24 个 `A-Z a-z 0-9 _ -` 字符，合计 27 字节。内部 UUID、Agent ID、外部引用、编码替换、斜杠续段、尾空白、查询、请求体、重复或不符的 Host、重复认证头、含糊报文边界或方法覆盖一律拒绝。禁隐式 HEAD、模糊匹配、列表和批量请求。普通发现路径仍按 CTR-RES-001 至 002 处理。

使用权威库的全新只读 RepeatableRead 快照，在同一个快照中核调用方当前关系和授予，再按已批准的公开 ID 精确查目标及其唯一主体。查无目标只在确认查询完整且行数为零时成立。显式选择必要字段，目标仅允许公开 ID、关联主体 UUID、客户及主体状态、主体类型、Agent ID 和核对所需的两项外部引用。禁止 `SELECT *`、读取秘密或其摘要、资源数组、目标授权、其他个人信息和轮换记录。禁止跨快照拼接、跟随 successor、走迁移适配器、查询副本、复用旧结果或读取用户保管库。不得调用创建、验密签发、轮换、写库或修复路径。

期望 Agent ID 使用 CTR-RES-002 精确语法。比对主体类型为 agent、Agent ID 逐字一致，且两行外部引用分别为 C.4 定义的 `agentcore:v1:principal:` 和 `agentcore:v1:client:` 加同一预期 ID。只报告保存关系，不声明 canonical、凭据可用、授权可用或可写入。任何后续需要规范身份的行为仍须独立满足 CTR-CIF-003 至 006。禁止将观察提升为许可。

### CTR-CUT-006 · 封闭结果、时间和失败

合法读取按表从上到下判定。全部可确定的业务结果用 HTTP 200、UTF-8 JSON，禁止额外字段、重复键和空标识。`state` 是唯一分类，不能只读 HTTP 状态。仅 MATCH 回显已经批准的公开标识，其他结果绝不返回错绑对象或实际所属人。

| 互斥条件，按先后判定 | 响应 |
|---|---|
| 目标查询确证零行 | `{"state":"ABSENT"}` |
| 目标非唯一、关联断裂、必需状态未知、结果自相矛盾 | 按不可判定失败 |
| 客户已撤销 | `{"state":"REVOKED"}` |
| 客户活跃，主体明确为非 agent 或与已核预期不符的非空 Agent ID 或外部引用至少有一项 | `{"state":"MISMATCH"}` |
| 无法取得核对所需的完整绑定字段 | 按不可判定失败 |
| 关系相符，主体已停用 | `{"state":"PRINCIPAL_DISABLED"}` |
| 关系相符，客户及主体均活跃 | `{"state":"MATCH","client_id":"<已核公开 ID>","agent_id":"<已核 Agent ID>"}` |

除确证错绑所需的已知不等值外，空值、缺字段和无法核实都不等同于不匹配。确定的非 agent 类型本身即为错绑。不能把响应丢失、错误、权限不足或读取超时当作不存在。TLS 失败直接拒绝连接。可处理的 HTTP 错误只回 `{"error":"<固定码>"}`。方法错误为 405 `METHOD_NOT_ALLOWED`，格式错误为 400 `INVALID_REQUEST`，认证失败为 401 `UNAUTHORIZED`，无专用许可、越界或撤权为 403 `FORBIDDEN`，限流为 429 `RATE_LIMITED`，资料冲突、依赖、审计或核验不可得为 503 `UNAVAILABLE`，超时为 504 `TIMEOUT`。全部结果及错误禁止缓存、重定向和自动重试。

从收到请求至提交响应总限时 5000 毫秒，涵盖授权、排队、查询及提交前复核。超时、取消或断开后废弃迟到结果。每次新读均需重新验证，保留可核实的脱敏请求关联、批次、授权代、起止时间、分类和交付结果。只允许经独立受保护审计渠道记录，业务库零写。释放前须可靠登记，交付不明保留 UNKNOWN。禁止记录原始 URL、客户或主体标识、票、请求体、响应正文、密钥、秘密及可重放材料。Core 必须能在真实调用验收中重核成功回显与本次输入一致。错绑、缺失、停用、撤销和任何不可判定均不得驱动 S1/S2、存储写入或自动恢复。

### CTR-CUT-007 · 原有装配与专用接入

切前只使用原批准的在役制品证明已有接口迁移。禁止更改 `scripts/assemble-precut-auth.mjs` 固定的旧版提交、安装投影、配对差异或用其承载 State F、WTI。按工作项 V4 和限额 V4 复核原有客户、入口、签收、计数、审计、在途和回退。原装配例外在其回退或正式切换时终止，不能直接继承到新包。新制品内仍需的行为必须有切后适用的独立依据及受审实进程证明。若无该依据，须有原权威确认的完整退役证据，否则拒绝资格。原 Inquiry 未了窗口须依 CTR-AWTA-008 在原版本完成处置，禁止重写旧回执。

WTI 按 CTR-WTIIN-001 至 008 和 CTR-AWTA-001 至 009 办理。缺正式监听、控制面、可信对端或关闭证据时停止并拒绝本批资格。切换步骤 7、8 要求正式专用 mTLS 端点、关闭控制面和对应真实程序依序就绪，调用方仅在步骤 8 启用。步骤 6 装载即保持业务关闭。保持零 Trace 业务客户、零 Trace 授予、零真实票和零披露。关闭负控必须在读取业务凭据或访问授权库前拒绝，不得为验证而注册、临时授权、访问真实来源或取业务票。第 9 步完成仍须另获实际接入和具名授权，才可按原契约处理真实签发。

### CTR-CUT-008 · 停止和回退

任一必需依赖、装载或授权状态漂移立即撤销相应就绪，封闭受影响入口、排空或废弃在途，保留审计与不可判定项。禁止静默切换程序、热换清单、自动重启进旧协议或按请求改走其他入口。独立核实旧版仍可安全恢复，含已完成操作、撤销、在途票、数据库兼容和客户依赖。按 CTR-ACT-005、008 的单独授权整包回退，不能让旧配置复活任何撤权。恢复事实不明则维持关闭并按原键核账。不得将回退视为本批有效激活。

## 10. Acceptance

以下均须绑定同一批次和各自实际环境、执行版本、命令、收据摘要及独立审核。E1 为洁净隔离构建与离线核验。E2 为同一制品的独立真实进程、新临时库和合成身份。E3 加入获独立授权的固定 SHA Core 真实调用方及主规范联验矩阵。P 仅为日后另批的正式步骤。E1 至 E3 不得借用 P 的秘密、状态或业务数据。

| ID | Contracts | Method | Environment | Required evidence | Expected result | Failure condition |
|---|---|---|---|---|---|---|
| ACC-CUT-001 | CTR-CUT-001 | 独立展开、解析和重算，替换同版本快照、补入未调用旧模块、隐式加载或改动依赖 | E1、E2 | 两侧清单、摘要与装载轨迹 | 精确一致，所有变体拒绝 | 仅核入口、版本或自报清单 |
| ACC-CUT-002 | CTR-CUT-002 | 双向枚举挂载与真实请求，正反测公开、真人、direct、OBO、目录、管理、专用入口和旧令牌 | E2、E3 | 路由、依赖、签发和领域拒绝对照 | 原授权语义保留，旧协议及跨通道请求拒绝 | 缺调用面、旁路、错误授权或兼容回退 |
| ACC-CUT-003 | CTR-CUT-003 | 换库、信任根、保管源及启动条件，删除专用程序，尝试把子集计为完整 | E1、E2、E3 | 监督、启动、版本化迁移、退出及分阶段资格回执 | 不合格拒绝，子集永不计步 | 把启动或局部对拍计作完整联验 |
| ACC-CUT-004 | CTR-CUT-004 | 使用有效管理票但无专用绑定，交换对端、目标、代次和调用程序，测试在途撤权 | E2 | 对端、绑定、脱敏读取数与关闭先后 | 未准入目标零查询，撤权确认后零释放 | 管理权限单独解锁或重启复开 |
| ACC-CUT-005 | CTR-CUT-005 | 正例覆盖下划线及连字符，试内部 UUID、编码别名、假前缀、重复头和并发状态变化，复核发现路由 | E2 | 原始路径判据、语句投影、快照及零写证明 | 仅精确 ID 和同快照，发现路径不变 | 误命中、读秘密、混快照或修改持久状态 |
| ACC-CUT-006 | CTR-CUT-006 | 覆盖表中各状态、误绑另一活跃主体、无权限、断库、迟到响应、审计失败和错回显 | E2、E3 | 脱敏状态矩阵、请求顺序、调用侧拒绝和零写核对 | 不可得与不存在分离，错误终止 | 错误判缺失、提前创建或引发自动恢复 |
| ACC-CUT-007 | CTR-CUT-007 | 独立对照旧制品与专用安装，复验入口负控和第 7、8 步先后 | E2、E3，另批 P | 配对、限额、退出或延续证明及关闭计数 | 无借权，新正式入口按阶段关闭业务 | 混用旧配对、缺正式程序或负控读业务凭据 |
| ACC-CUT-008 | CTR-CUT-008 | 中断后核对在途，试失效旧包与合法整包恢复 | E2，另批 P | 前后制品、审计、撤权、在途与核账结果 | 失效保持关闭，已完成操作和撤权均保留 | 回退复活授权、双协议或重发未知效果 |

## 11. Alternatives and disposition

ALT-CUT-001 · 拒绝把旧服务改为固定模式后直接发布，归档仍携带旧入口。ALT-CUT-002 · 拒绝复用发现接口或只凭通用管理权限核对客户，两者均缺按目标核准的关系。

## 12. Migration, compatibility, and rollback

本案不创建激活记录，无生产变更。执行顺序、失效和整包回退分别受 CTR-ACT-005 至 008 和 CTR-CUT-008 约束。已有历史合同、生产权威和生效事实均保持原义。

## 13. Open questions

方案无待定的规范选项或部分替换。接受权仍在仓主或明确授权的维护者。固定调用方、完整制品、实际安装和生产授权均为后续必须单独验证的事实，不预设已满足。
