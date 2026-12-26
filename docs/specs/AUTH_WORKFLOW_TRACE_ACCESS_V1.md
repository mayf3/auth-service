---
spec_id: AUTH_WORKFLOW_TRACE_ACCESS_V1
status: accepted
accepted_by: "Codex Root as expressly delegated maintainer for Workflow Trace"
accepted_at: "2026-12-26T01:57:20.327128+00:00"
accepted_proposal_head: 5b520fcfe633e750aca73d69e9597656eb51e726
independent_review_sha256: 73c92d9e47e6860e1e1a01c4dee519216616df8296773a81f10827893a351f4b
acceptance_base: a6d09ab5f2736262adbb74d4c92bb10affbbc9bb
acceptance_scope: "Effective upon merger to main. Only contracts within this document's authority. No production apply, new live grants or private-history access."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - Workflow Trace direct machine audience, exact grant migration and coordinated revocation
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V2
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
external_authorities: []
pending_external_dependencies:
  - repository: mayf3/dsh-agent-core
    proposal: AGENT_CORE_WORKFLOW_TRACE_INFRASTRUCTURE_V1
    source_base: a34dc67dc4bf2ca732c2a1b00929c598e038f25b
    status: pending_independent_acceptance
supersedes: []
superseded_by: null
owners:
  - mayf3
---

# AUTH_WORKFLOW_TRACE_ACCESS_V1 · Workflow Trace 读取身份与撤权

## 1. Goal

让已获准的 Debug、治理、优化工作流只提供一个实例 ID 就能由受信读取器取得与用途相符的 Trace。Auth 只回答哪个机器主体取得了哪组能力。Core 必须能在实际交付处停止披露，即使该机器手上仍有未过期的 JWT。

**获委托采纳，合入主线后仅按本契约实施。无生产操作权限。** 本文不注册 audience、不签发凭据、不变更 grant。所有验收均为未来要求。

## 2. Scope and non-goals

本仓范围为一个新增的 direct machine audience、五个不透明 scope、最小授权与撤权离线工具、审计和相容性检查。跨仓约束只定义本仓接入前须验证的对端行为。会话发现、清单、用途、资源 ACL、正文、导出、删除和交付由各来源、Core 与受信 Broker 负责。采集上报、来源读取和最终消费者权限分别建立，互不隐含。

不改变用户登录、已有委托、旧执行历史、自读或审计、专属 Inquiry、原生会话的访问边界。不新建通用授权管理 API、在线 token introspection、跨仓共享密钥库或业务授权表。

## 3. Authority and dependencies

- 按 [开发治理 V2](AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2.md) 首轮为 NEW。本次在同一读取身份、授权迁移和撤销决定内修订 `4c2370d11b3fe8b893d997b7c3c6a2578d206884`，走 `AUTHOR / AMEND + CONTROLLED / EXEC_PLAN / docs-first`。缺口是旧 [Execution History](EXECUTION_HISTORY_AUTH_CONTRACT_V1.md) 明令 audit 不授予解密或原文权。独立新增资源可保持旧合同原义。
- 父权威为 [Minimal Auth V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md) 及其保留的 V1 [claims](../contracts/minimal-auth-v1/claims-and-profiles.md)、[grants](../contracts/minimal-auth-v1/grants-and-audiences.md)、[delegation](../contracts/minimal-auth-v1/delegation.md) 和 [conformance](../contracts/minimal-auth-v1/conformance.md)。保留 [Owner Inquiry](AUTH_SERVICE_OWNER_INQUIRY_V1.md) 专属版本和身份约束。
- 跨仓输入为 Core Program 提案 `AGENT_CORE_WORKFLOW_TRACE_INFRASTRUCTURE_V1` 上述精确提交的 CTR-WTI-012 至 014。配套候选 `AGENT_CORE_WORKFLOW_TRACE_IMPLEMENTATION_V1`、`SVC_WORKFLOW_TRACE_SOURCE_V1`、`DSH_WORKFLOW_TRACE_CAPTURE_V1` 分别负责出口、工作流来源和会话采集。均无权修改本仓，本文也不授权其实施。
- 本轮交付边界为可独立评审的提案、差异证据与反例。接受前应固定四仓对读版本、联合向量、Broker 所属权和撤权责任人，独立完成领域评审。各仓相应 authority 正式接受并进入实施基线后方能据其开发。若需改变旧票有效期、授权主体、撤权语义或既有强制版本守卫，重新预检，先由相应权威修订或替代。

### 3.1 上位权威逐项处置

| 现有责任 | 处置和不可越过的边界 |
|---|---|
| Minimal Auth V2 的 CTR-MAFV2-001 至 004、010、011，冻结的 [V0 机器票](../contracts/WORKFLOW_RS256_MACHINE_TOKEN_JWKS_V0.md) 与 [V0 委托](../contracts/WORKFLOW_AGENT_OBO_TOKEN_EXCHANGE_V0.md) | 保留。独立新增 direct audience，保留原 1.3.0 历史证据、V0 现有生产责任、原离线断言与切换次序。Trace 属于 `CUT_INTRODUCED_SURFACE`，不在当前生产面主张可用性。不得构建新的双协议发布制品。 |
| 旧 execution-history、[Owner Inquiry 身份](AUTH_SERVICE_OWNER_INQUIRY_V1.md) 和[专属 TLS](AUTH_SERVICE_OWNER_INQUIRY_LOCAL_TLS_V1.md) | 保留。无旧 scope 扩展、无凭据迁移、无专属端口或授权仪式复用。旧运行摘要约束见 CTR-AWTA-008。 |
| [身份基础](AUTH_SERVICE_CANONICAL_IDENTITY_FOUNDATION_V1.md) CTR-CIF-003 至 006、[主体登记](AUTH_SERVICE_CANONICAL_SUBJECT_ENROLLMENT_AND_SOURCE_BINDING_V1.md)、[轮换](AUTH_SERVICE_MACHINE_CREDENTIAL_ROTATION_AUTHORITY_V1.md) | 保留。只使用既有受信身份，隔离库专用合成夹具遵守形状与绑定，禁止把测试身份登记、凭据初始化或停发流程推广到已有客户。不得修改通用停用、撤销、轮换和紧急入口的既有语义。 |
| Trace 专属能力、本地迁移和接入验证 | 本提案承担。来源实际访问权仍由来源决定。受控验证[计划及运行手册](../plans/AUTH_WORKFLOW_TRACE_ACCESS_V1.isolated.md)仅约束执行，不代替产品权威。 |

本范围不改变任何 accepted 决定，无需整份继任。若要求在既有双协议制品新增生产面、绕过 V2 九门、使旧签发断言瞬时无效，必须先由架构所有者整份继任 V2。若要改变专属 Inquiry 的持有者、回执、通道或撤权语义，或把已有停用、轮换改为依赖 Trace 可用性，须先分别整份继任相应权威。本提案均不选择这些路径。

## 4. Current State

**STATE-AWTA-001** · 2026-12-26 UTC 本地只读源码基线 `mayf3/auth-service@a6d09ab5f2736262adbb74d4c92bb10affbbc9bb`（下称 B）。注册表 1.17.0 有 17 项，无 Trace。已存在 direct 签发、离线验签和单客户迁移基础。没有证据证明 Core 的跨来源撤权联锁已生效。依据 OBS-AWTA-001 至 003，仅限源码，未检查部署、实际客户或授权。

## 5. Observations

同 B 与上述观察日期，可用 `git show <B>:<path>` 和 `git rev-parse <B>:contract-bundles/minimal-auth-v1` 重放。

| ID | 核对对象与直接观察 |
|---|---|
| OBS-AWTA-001 | `contract-bundles/minimal-auth-v1` Git tree `acf1de872b0a5d77f874b6bec45dba7b038331c6`。manifest 与 registry 均为 1.17.0。机器 TTL 600 秒，容差 60 秒。`src/lib/oauth/v1/contract.ts:102–122` 精确限制版本与行摘要，其他版本含 Owner Inquiry 即拒绝。`scripts/owner-inquiry-v1.ts:51–52` 也固定版本和运行摘要。 |
| OBS-AWTA-002 | `src/lib/oauth/v1/direct.ts:79–139` 检查注册、主体、客户、口令和授权子集。`signer.ts:110–147` 签发时写入身份和 scope，未写 grant 版本。`exchange.ts:190–240` 分开处理委托目标与受信代理的输入 audience。 |
| OBS-AWTA-003 | `prisma/schema.prisma:281–292,492–510` 定义按客户与 audience 唯一的 MachineAccessGrant 及 GrantChangeAudit。`src/lib/oauth/v1/execution-history-grant.ts:43–156` 有自读供应路径和受控迁移先例。V1 claims §9–10 的离线验证规则保留签发时断言。 |
| OBS-AWTA-004 | `661b121a1ca7c43166c58ab7e806912a28b4255b` 的 1.16.0 与 `3dc98f0^` 的 bundle tree 均为 `acf59593a12a23e92270e2e48cc906d40a1253fb`。按 `scripts/prepare-minimal-auth-v1.mjs` 的逐文件及 JSON 算法在内存重算，B 的 17 项前 16 项与 1.16.0 一致。见手册坐标表。 |
| OBS-AWTA-005 | B 的 V2 §3.5 指定路径 `docs/contracts/minimal-auth-v2/activation/MINIMAL_AUTH_FOUNDATION_V2_ACTIVATION_V1.json` 无 Git 对象。B 的 manifest 为 production not_ready。`src/config/env.ts:14–29` 默认 v0 且有数据库默认值。`src/routes/oauth.ts:153–157` 按模式分派。未查生产配置，未证明现网版本。 |
| OBS-AWTA-006 | B 的 `src/lib/oauth/v1/owner-inquiry.ts:173–181` 核对确认回执中的运行摘要。`grant-migration.ts:85–144` 通用回填对 Inquiry 设例外，其他注册项可被旧资源路径枚举。`prisma/migrations/20261219000100_*/migration.sql` 依赖已有工作流行，`20261219000200_*` 单独修复旧行版本。`tests/oauth/mcp-conversation-audience-v1.test.ts:133–160` 以临时 PostgreSQL 加 Prisma 建模做隔离验证。`tests/oauth/owner-inquiry-v1.test.ts:70–86` 从 users 前驱直接重放实际 SQL，能保留本用例需要的审计约束。 |

## 6. Claims and assumptions

| ID | 支持状态、判断与不确定性 |
|---|---|
| CLM-AWTA-001 | SUPPORTED · 可以复用 direct profile。新 audience 仍需单独走精确版本审查，旧自动供应不可沿用。依据 EVD-AWTA-001。 |
| CLM-AWTA-002 | SUPPORTED · grant 删除只阻断后续授权签发。单凭离线 JWT 无法知道签发后的变更。依据 EVD-AWTA-002。 |
| CLM-AWTA-003 | OPEN_ASSUMPTION · 所有影响 Trace 的权限变更与披露路径均可接入同一撤权顺序。缺失联合故障证据，旁路或不可用的来源足以推翻，不能据此开放。 |
| CLM-AWTA-004 | SUPPORTED · 可独立验证 1.16、1.17 与新候选的注册和行为兼容，必须额外隔离旧回填、固定旧回执及空库引导。无权推断新版本可在生产增量上线。依据 EVD-AWTA-003。 |

## 7. Evidence relations

- EVD-AWTA-001 · B 的 OBS-AWTA-001、002、003 支持 CLM-AWTA-001，限于接口、注册和存储结构，不证明新版本已冻结。
- EVD-AWTA-002 · B 的 OBS-AWTA-002、003 与 V1 claims 离线规则支持 CLM-AWTA-002。它们无法证明 CLM-AWTA-003，后者由 ACC-AWTA-005 至 007 在跨仓隔离环境检验。未发现相反的本仓权威。
- EVD-AWTA-003 · OBS-AWTA-004 至 006 和 B 的 V2 CTR-MAFV2-003、011 支持 CLM-AWTA-004。仅支持历史字节一致与隔离设计的可行性。实测兼容、撤权和签发仍须 ACC-AWTA-008、009 独立证明。

## 8. Decisions

以下为请 Auth 维护者裁定的提议。Core 与来源所有者独立裁定各自出口和政策。

| ID | 选择与理由 | 落点 |
|---|---|---|
| DEC-AWTA-001 | 使用独立 audience、精确机器主体和无继承的 scope 集合，避免扩大已有调用者权利。 | CTR-AWTA-001 至 003 |
| DEC-AWTA-002 | 以受审计的单客户迁移管理 grant，以独立的 Core 出口控制当前披露。旧票有效期与业务停发可分别验证。 | CTR-AWTA-004 至 007 |
| DEC-AWTA-003 | 先冻结增量，再以同一 Auth V1 发行逻辑、真实数据库和合成主体执行隔离联验。生产制品及旧身份原位保留。 | CTR-AWTA-008、009 |

## 9. Contracts

### CTR-AWTA-001 · 只追加已审查的版本

拟用 **1.18.0**。若被占用或基线变化，停止，重钉版本并重审完整差异。唯一新增注册项如下，保留前 17 项内容及顺序。

```json
{
  "audience_id": "workflow-trace",
  "resource_service": "workflow-trace",
  "scope_namespace": "trace",
  "accepted_principal_types": ["agent", "service"],
  "human_access_enabled": false,
  "machine_access_enabled": true,
  "delegated_access_enabled": false,
  "registered_scopes": ["trace.causal.read", "trace.export", "trace.inspect", "trace.payload.read", "trace.session.full"],
  "status": "active",
  "freeze_ready": true,
  "notes": "Direct machine access to the managed Workflow Trace reader."
}
```

同步 manifest、registry、metadata、fixtures、schema 校验、`validate.mjs`、候选快照和 `scripts/prepare-minimal-auth-v1.mjs` 生成链。按既有流程先审精确 source commit 再冻结，保留 production 与 consumer 门。运行时只新增独立 1.18.0 分支，核对冻结、来源、manifest、registry、全量行摘要及生成摘要。不放宽 1.17.0 和更早版本校验，旧版本注入 Trace 必拒。同步 `tests/helpers/load-candidate-snapshot.ts` 与 `tests/oauth/` 固定版本回归。专属 Owner Inquiry 脚本保持原版限定，其既有撤权能力若无法保留，阻止升级。生产签发还须另有发布、接入与实际授权权威。本提案只允许按 CTR-AWTA-009 在隔离验证中开通。未冻结候选只可进入独立的测试生成目录。

### CTR-AWTA-002 · 签发与受信凭据

受信 Broker 在实际调用处从受保护保管库选择已登记的独立机器身份，绑定经验证的运行主体。固定可信 HTTPS `POST /oauth/token`，Basic 认证，表单 `application/x-www-form-urlencoded` 仅含 `grant_type=client_credentials`、`resource=workflow-trace` 和一次 `scope`。禁止调用者指定签发端、客户、代理或自带 bearer。不得向模型、工具或来源转发 secret 或 token。

1. 必须为活跃 MachineClient 和活跃绑定主体，凭据正确，grant 同 audience、非空、无重复、均已注册且版本有效。请求以单个 ASCII 空格分隔，允许请求乱序，每项精确属于 grant。拒绝通配、大小写替代、重复、混域、空项及静默缩权。沿用 V1 错误，错误客户为 `invalid_client`，不支持的目标为 `invalid_target`，缺 grant 或越权为 `invalid_scope`，库表与快照冲突或坏 grant 为 `temporarily_unavailable`。畸形请求按现有解析规则拒绝，均不签票。
2. 成功仅返回 `access_token`、`token_type=Bearer`、`expires_in`、`scope`，保留 no-store、no-cache。scope 恰为请求集的无符号 ASCII 升序字符串。按 V1 RS256 验签，可信 JWKS、精确 `iss=auth-service`、单字符串 `aud=workflow-trace`、`version=v1`、`type=token_use=access`、主体 UUID `sub`、公开 `client_id`、唯一 `jti` 和 `nbf=iat<exp`，最长 600 秒。`principal_type=agent` 必有绑定的 `agent_id`，`service` 必须省略。拒绝人类 token、角色、act、azp、旧版、刷新、未知密钥或无效时间。禁止把此资源用作 OBO 目标，禁止列入任一代理接受的输入，存在错误代理配置也必须阻断交换。
3. Auth 不接收业务参数。JWT 不添加租户、实例、用途、来源、交付 ID 或撤权版本。Core 本地按 V1 校验票及绑定身份，不回查 Auth 当前 grant。验证器保留既有时钟容差，受管出口的许可不得延至 JWT 的 exp 之后。长读取可由 Broker 重新取得同身份、同能力的票并重验全部政策。失败即停发，不续用过期许可或替换成权限更宽的身份。仅 JWT 轮换且其余授权完全相同时，允许在原快照、原授权代和原交付内继续，重签本身不延长业务许可。

4. Trace 专属路由必须在通用解析器丢弃未知字段之前拒绝多余字段、重复认证或内容类型、query、含糊编码及代理伪造。仅服务端在启动时绑定的受信隔离通道可以进入本次验证，默认普通监听器、v0、v1_shadow、旧 TLS 和任何未知通道均拒绝 Trace 签发。不得给旧客户增加请求限制。

### CTR-AWTA-003 · 消费者权限交集

资源服务负责以下接口映射。受信入口只允许一个实例 UUID 和可选视图，默认 FULL。按固定选择器取本次所需最小集合。Auth 只比较字符串集合，即使合法子集只有 `trace.session.full`，该票也不能在 Core 完成 FULL。

| 操作 | 必需集合 | 还须由 Core 和来源确认 |
|---|---|---|
| SUMMARY | `trace.inspect` | 根可见性和每项安全投影 |
| CAUSAL | SUMMARY 加 `trace.causal.read` | 直接关联的实际来源、主体和分类。读原始工具 I/O、模型输入或附件还须 `trace.payload.read` |
| FULL | `trace.inspect`、`trace.causal.read`、`trace.payload.read`、`trace.session.full` 四项齐全 | 所有参与会话从起点起逐代、逐段均获准。共享 main、他实例内容、委托前缀和混合块须覆盖全部来源 |
| 受管导出 | 所选视图所需集合再加 `trace.export` | 受管目的地、计算主体、保留期和接收审计。受信读取器内部核验无需 export，禁止开放式离线副本 |

必须将客户和主体同时绑定实际运行、获准定义版本、操作者、目的、消费端和目标集合。机器自用须有本身的来源权。代表人类的 SERVICE 还须通过独立受信路径绑定当前已认证用户并叠加该用户的逐来源权限。缺少该契约就关闭此入口。禁止复用同服务另一用户的上下文。用户身份、运行授权或目的授权须在受控入口绑定明确期限，超时即阻断后续释放。父子关系、会话 ID、旧 `execution.history.read/audit`、调度权或上报权均不授予 Trace 能力。

根未获准或不存在时统一隐藏。根已获准但来源受限时保留所求视图，仅给安全的 `RESTRICTED` 或拒绝，禁止静默回退或返回完整回执。无法区分来源的混合内容整体受限，禁止借 Inquiry、历史输入、摘要、原文哈希、计数、排序、搜索、链接或错误泄露。副本、分析结果和受管导出按全部来源限制的交集复核。

### CTR-AWTA-004 · 独立迁移和最小审计

- 禁止默认或批量授权。不得接入 fleet、自读或共享客户自动供应。仅允许经所有者单独批准、固定 Git SHA 的离线迁移。先独立核对注册行，每次授权只针对一个具名注册客户和本 audience。审批绑定公开 client ID、库内客户与主体 UUID、类型及适用的 agent ID、精确前后集合、操作、迁移执行窗口和 CTR-AWTA-006 的停发凭证。禁止凭据复用和主体换绑。新增及扩权须活跃，已停用客户仍可撤权。
- 在串行化事务中按迁移标识和客户加锁，校验主体、审批、`expected_grant_version`（无现存记录时为 null）、精确 before，以及审批时该客户已有 GrantChangeAudit 的 change_id 全集排序摘要，防止删除重建后版本重复。新建版本 1，有变更的非空替换加一，撤最后一项删除行。无变化不增加版本。partial revoke 用 replace，最后撤销用 revoke 和 SQL NULL after。
- 与写入同事务记录 `migration_id`、`source_git_commit`、`operator_id`、`approval_ref`、`reason`、客户、操作、预期与结果版本、before/after、时间和唯一 change_id。删除时结果版本记录原版本，无行可撤时审计版本记 1，两者均不创建 grant。无变化的独立指令也留审计。相同迁移标识先查不可变原始指令和结果，全同仅重放原凭证，不证明当前仍有权。任何参数变化、并发冲突、审计失败均不得产生新写入。结果未知时按原标识核对，禁止换号重试。
- Auth 只保留本域安全审计及不透明审批引用。不得保存工作流根、来源清单、正文、查询目的详情、密钥、JWT、明文请求或可复用票据。迁移验证材料由获准控制面保管。业务访问审计由 Core 在各次披露前可靠登记，失败不得释放。

### CTR-AWTA-005 · 跨来源许可与实际交付

这是联合接入条件，不增设 Auth 数据接口。协议 `wireProfile=WTI/1`。来源只接受已有明确授权的受信取证路径或单独接受的来源契约。采集传输凭据、Trace JWT 和来源访问凭据禁止互换。来源向隔离验证器证明不可见清单也必须有独立权限。

1. Core 将可信上下文与根解析结果绑定为 `tenantId, environmentId, workflowInstanceId, rootRevision`，最后一项为无前导零的正十进制字符串。来源通过双向认证的受控通道确认该域、实际接收主体与用途、资源范围和分类、允许动作、当前政策代次、最早到期与撤权联锁。拒绝缺项、版本不匹配、过期、重放、未知来源或无法确认当前权限。来源不得仅签一张可独立离线使用到过期的许可。
2. Core 持有不可复用的 `authEpoch`，与授权依赖集合绑定。它不等于 JWT 的 jti、grant 版本或根版本。一次整包使用一个 `deliveryId`，每次实际放行使用新 `releaseId`，包含同片重取。出口核对主体、客户、使用者、运行、用途、域、视图、接收端、授权代、许可期限及该步已确定的 snapshotId、manifestDigest、对象和字节范围。结构摘要取确定性 JCS 的 UTF-8 字节，正文直接取原始字节，均用 SHA-256 小写十六进制。
3. 入口、每页、每片、缓存命中、续租、恢复、复读、导出、最终签收与回执再消费均需当前许可。许可校验、审计登记与最后向接收方移交必须与撤权串行。排队、预取、已检查但未送出的字节仍属受控侧，撤权先发生就必须丢弃。无法确认交付结果时不得出成功回执，复取重新授权。已交给对端的字节不可追回，后续读取及分析结果外发仍受控。

### CTR-AWTA-006 · 先关出口，再撤权，隔离旧票后重开

V1 允许已签 JWT 在有效期内离线验证。要求即时停止的是**新披露**。所有受保护路径须遵守以下时序。

| 阶段 | 必要操作与失败语义 |
|---|---|
| 关闭 | 任何影响许可的变更先由 Core 受控出口持久登记关闭，失效旧 authEpoch，阻断新许可、已有响应剩余分片、游标、对象、缓存副本和旧回执的后续使用。变更与最后交付必须有唯一先后顺序。来源、客户、主体、凭据、用途、目的地、保留期和删除均受此约束。无法定界时停整个受影响域。 |
| 确认 | 所有可交付进程和副本均已被隔离或确认停止，未交付缓冲作废，无法证明已完成的释放按未知处理。由可信控制面出具不可伪造、一次性绑定变更编号、部署域、目标客户、audience、操作前后摘要、关闭代次及时间的凭证。迁移工具验证其来源、绑定和持续关闭状态。故障、陈旧证据或分区均不得确认撤权完成或自动恢复。 |
| 变更 | 涉及 Auth 的变更按上述凭证执行固定版本迁移。先冻结受影响的旧签发路径，排空或废弃在途授权，核对所有签发者均已采用新状态。数据库事务失败也保持出口关闭。纯来源变更由来源提交并确认当前代次，不能用改 grant 代替。 |
| 重开 | Auth 变更后须证明旧签发者全部停止，求所有旧票最后可能的 iat 上界 T，含在途请求和签发端时钟误差。所有验证端可信当前时间下界严格超过 T + 600 秒 + 60 秒后，才允许有权主体重新取票。无法证明时间界限就保持关闭。纯来源变更也须重验来源、丢弃旧许可并重新取票。重开总是重新核对主体、当前策略、授权与删除清单，签发新 authEpoch 并建立新交付。 |

关闭确认必须持续有效直到独立批准的重开。仅靠后台通知、短 TTL、普通分布式锁过期或“先检查后发送”均不满足。若通用停用、轮换、紧急处置、数据库恢复或某来源可绕过关闭，**禁止接入该域**。紧急停用本身不得因 Trace 受阻，须同步隔离受影响出口并按安全事故处置。不能承诺 Auth 离线 JWT 本身瞬时作废。

#### WTI/1 的离线停发凭证

以下为配对 Core `docs/contracts/workflow-trace-v1/WIRE.md` 的唯一 Auth 扩展。只用于离线迁移，OAuth 路由不接收此对象。联验前由安装方固定配对提交、协议字节摘要、独立控制面的签名角色与公钥清册。封闭记录如下。

```text
Signed = {kind,signerKeyId,body,signature}
FENCE.body = {wireProfile,changeId,tenantId,environmentId,audience,clientId,operation,
              planDigest,beforeDigest,afterDigest,closedEpoch,closureDigest,issuedAt,expiresAt}
```

- kind 固定为 `FENCE`，wireProfile 为 `WTI/1`。签名按附录为专属 Ed25519 对 `JCS({kind,signerKeyId,body})` 的签名，使用无填充 base64url。H 对 JCS UTF-8 字节计算 SHA-256 小写十六进制。拒绝非规范编码、重复或多余键、错角色、未知键、过期或撤销。JWT 的 RS256 信任链不能签此凭证。
- changeId 为本次 migration_id，closedEpoch 为独立控制面已持久化、不可复用的停发代次，均用小写 UUID。部署域为 tenantId、environmentId。audience 固定 `workflow-trace`。operation 取 REGISTER、CREATE、REPLACE 或 REVOKE。仅全域注册 REGISTER 的 clientId 为 JSON null，其他取公开客户 ID。只准与一个部署域唯一绑定的专项客户。范围不明或跨域共用时扩大停发并拒绝本迁移，不能以局部凭证代替全域关闭。
- planDigest 为 H(独立批准的不可变迁移计划)，含构建、库指纹、目标绑定、变更与审批、审计前态及窗口，排除 FENCE、签名和可变结果。beforeDigest、afterDigest 分别对计划中精确前后投影取 H。注册投影为注册行的稳定字段，grant 投影为 `{machineClientId,audienceId,scopes,version}`，库内 UUID 和 ASCII 升序 scopes，version 为表内正整数。缺行使用 H(null)。closureDigest 为 H(可信控制面持久关闭记录)，其原件必须能独立复核关闭范围、停发代、进程清册、排空和旧主隔离事实，签名不能代替持续关闭检查。
- issuedAt、expiresAt 是无前导零的十进制 Unix 毫秒字符串，签发在关闭确认后，适用窗口左闭右开且不得超出批准窗口。仅提交时有效且实际关闭未解除才可变更。控制面在迁移结束和独立核对前不得重开。凭证过期不会自动重开。已提交的相同指令只读复核原回执，不能二次使用该凭证、跳过关闭或重获授权。

### CTR-AWTA-007 · 失败与恢复

任何必需依赖缺失、授权不可判定、受控读取器失联、审计不可用或验证超时即停止相关披露，不改用高权服务、旧快照或本地日志。重启、旧副本接管及备份恢复默认关闭，先恢复不可回退的停发与删除记录，再回放迁移审计、比较授权及来源当前状态，最后走 CTR-AWTA-006 重开。未证明一致则持续关闭。Auth 回退只可通过新前向迁移收窄或撤销，禁止重放旧配置放大权限。

### CTR-AWTA-008 · 1.16 和 1.17 相容性

1. 1.18 精确保留 1.16 的全部 16 项以及 1.17 单独追加的第 17 项。每版独立固定源、加载摘要和验证证据。禁用版本回退、动态替换旧受信摘要和按请求选版本。保留旧明示服务主体签发能力及 `svc-workflow` 数据库行 `version=1`。此值是表内模式版本，不能随 bundle 递增。冻结流程与产品激活分离。
2. 仅新增专用、固定提交的离线注册迁移。只创建缺失且无残留关联的 Trace 注册行，精确一致为只读重放，其他状态冲突。核验原有行和 grant 前后投影不变，同事务留下可核对的注册审计。不得经通用 backfill、legacy arrays、fleet 或创建客户隐式恢复注册或授予 Trace。回填见旧数组携带 Trace 必报冲突，独立 V1 grant 不得反向填入旧数组或被覆盖。缺注册时新资源关闭，旧资源按原合同运行。
3. 旧 Inquiry 的回执和专属脚本继续绑定原 1.17 构建。1.18 必须拒绝用旧回执冒充本版供给。任何更换共享版本之前，先证明无未了窗口，或由原授权方在原构建完成既有处置及独立核对。不得让升级打断已有可用窗口，也不得为通过校验改写回执。1.16 没有该项时禁止从 1.17 文件推断实际登记。
4. 首次迁移从默认持久关闭的隔离域开始。专用迁移的授权、停发和审计按 CTR-AWTA-004、006 执行。已有通用授权入口无联锁时保持受保护域关闭，仍允许原紧急处置。不得要求通用路径依赖 Trace 才能安全停用。未知提交只查原指令，禁止重建更高权的旧授权。

### CTR-AWTA-009 · 真实 Auth 的隔离联验边界

1. 允许开发仅供非生产测试的 Auth 独立进程，固定 V1、单一受信 TLS 入口，使用本仓真实 OAuth direct 处理器、签发、JWKS、Prisma 和独立临时 PostgreSQL。只开放该用例所需的 direct `POST /oauth/token` 与 `GET /.well-known/jwks.json`。禁止 mock 凭据校验、预签票、模拟 issuer、另造身份映射、通用鉴权旁路、请求切换协议或加载未冻结的运行快照。不得安装到共享服务。隔离环境只用本次临时密钥与信任域，不能接受生产密钥或被生产信任。
2. 真实服务测试只能在独占、无业务数据的临时库上，以测试专用、不可用于生产库的引导流程建立合成 Principal、客户和初始凭据。按原规则校验 AGENT 规范身份与 Core Definition，SERVICE 无 agent_id。每个用途独立客户、独立凭据、空 legacy 数组、无代理或委托。首次交付只给对应受信进程一次，保管不明则不启用。任何复用、跨用途或非合成对象均拒绝。凭据不入 Git、参数、日志、对话或联验报告。
3. 同一个真实调用者的 Trace 与 Svc 来源读取可使用分别获准的两个客户。前者只为 `workflow-trace` 申请所选视图集合，后者只为 `svc-workflow` 申请 `workflow.read`，显式核对同一主体和两个用途绑定。创建、办理和派发夹具另外按 Svc 已批准操作使用独立身份或客户和最小权限，禁止借读票办理或授予 Trace 客户业务权限。注册和 grant 必须通过对应迁移与审计，禁止绕过本提案工具直接插入 Trace grant。
4. 必须证明真实 Auth 签发、来源鉴权和实际读取器。Auth OAuth 与 JWKS 的全部请求、响应及任何经网络传送凭据的链路一律使用已验证对端身份的 TLS，即便在本机也不得降级为明文网络。其他 WTI/1 专用通道按双方冻结的 WIRE 契约执行。跨进程网络须固定信任根及对端身份并使用 mTLS。仅隔离同主机可改用受保护的私有 IPC，由宿主绑定权限与双方进程身份，双方仍须独立验签。进程内适配器保持同等检查。以上例外不适用于 Auth OAuth 和 JWKS。fd 3 仅用于向受信测试协调者一次性交付初始保管材料，写一条后关闭，禁止重发、转录或充当业务通道。每个签发者、在途请求和实际披露入口可独立计数并被测试协调者隔离。关闸凭证须由可信控制面在实际关闭后出具，不接受调用方布尔声明。正例、注入故障、关闭清理和复验均须绑定真实进程、环境和精确版本。无法证明隔离则中止。不得将联验成功等同于生产部署或共享迁移成功。

## 10. Acceptance

以下均须执行，表内同行给出双向覆盖。E1 为隔离 Auth、临时 PostgreSQL、固定时钟、合成客户与测试密钥。E2 为 E1 加固定提交的 Core、Broker、Svc、Harness、来源策略和真实受控读取器，使用合成数据及可暂停的出口。每项保存实施提交、测试版本、配置摘要、脱敏结果及独立观测，不收集真实凭据或正文。缺必需证据不得通过。

| Acceptance / Contracts | Environment / Method | Required evidence | Expected result | Failure condition |
|---|---|---|---|---|
| ACC-AWTA-001 / CTR-AWTA-001 | E1 从 B 比对注册差异，执行生成、冻结、运行加载及存量回归。篡改一行、摘要、版本、数据库配置，向旧快照注入新项 | 生成链摘要、18 项逐行差异、旧脚本兼容报告 | 仅新项追加，旧 17 项等价，错误组合拒绝，专属 Inquiry 仍能依原规则撤权 | 旧约束放宽、冻结前签发、错误版本可用或破坏旧撤权 |
| ACC-AWTA-002 / CTR-AWTA-002 | E1 对 agent 与 service 覆盖五项的所有非空子集、乱序、重复、混域、空值、错客户、坏签名、过期、委托输入与目标 | 脱敏请求分类、精确 claim 键集合、授权结果和 V1 conformance 记录 | 合法子集精确回显，错误全部拒绝，SERVICE 无 agent_id | 静默缩权、接受 OBO、伪装主体、新增业务 claim 或凭据外泄 |
| ACC-AWTA-003 / CTR-AWTA-003 | E2 单实例正例逐视图比较。FULL 四项逐一移除，加入第五项受管导出。测试旧 audit、仅 session.full、共享 main、不同用户复用同一服务、仅隐藏来源不同的成对样本 | 权限矩阵、受控接收记录、对外响应和日志差异 | 获准读者验齐必需字节，未授权者无相应内容及隐藏差异，无 export 时只在读取器内核验 | 缺项成功、跨用户泄漏、伪完整或静默降级 |
| ACC-AWTA-004 / CTR-AWTA-004 | E1 覆盖建立、扩缩、最后撤销、停用后撤销、空操作、并发改写、删后重建、断连重试及审计故障 | 合成前后行、迁移指令摘要及变更审计逐项对应 | 精确迁移最多生效一次，合法空操作可核，冲突与审计失败整体回滚 | 版本重复导致旧指令生效、换参数重放、无审计写入或默认 grant |
| ACC-AWTA-005 / CTR-AWTA-005 | E2 长读取跨 token 续签、同片重取、错根版本、目的、接收端、重复 releaseId、来源拒绝和仅持上报权 | 独立接收字节计数、绑定字段与逐步许可轨迹 | 一包同 deliveryId，每次放行不同 releaseId，错误绑定无放行 | 使用旧许可、跨源借权、仅凭页尾或回显摘要签收 |
| ACC-AWTA-006 / CTR-AWTA-006 | E2 在授权后发送前、页间、缓存命中、导出与签收前暂停，分别并发撤 grant、撤来源和停用主体。替换 FENCE 的签发角色、计划、关闭代或域，重放旧凭证。加入迟到签发、旧 JWT、相同权限重授与时钟前后界 | 独立记录的出口移交顺序、停发确认、迁移提交、最后旧票时间上界和重开记录 | 关闭点后旧代零释放，不等 JWT 到期才停发，边界未过不重开，旧票换不到新许可 | 接受错配凭证、任一旧缓冲送达、先改 grant 后关闭、复用授权代、拿旧票签收或绕过停发 |
| ACC-AWTA-007 / CTR-AWTA-007 | E2 注入来源分区、审计中断、控制面失联、主从切换、回放旧备份以及未确认提交 | 故障时间线、持久停发与删除记录、恢复后首个许可和无泄漏扫描 | 默认关闭，仅在重建当前权利和停发事实后恢复 | 自动开放、旧备份复活许可、向高权身份回退或未知结果记为成功 |
| ACC-AWTA-008 / CTR-AWTA-008 | E1 对比三版注册和相同的旧正反例，覆盖旧版建行与修复、回填、专属回执、未知提交和升级中止 | 三版源及摘要、两条迁移前后投影、旧构建撤权和错误拒绝记录 | 原 16 项与第 17 项各守原义，Trace 新行零默认 grant，旧回执不可跨版 | 旧服务签发退化、回填提权、改旧摘要、打断旧窗口或放任错版 |
| ACC-AWTA-009 / CTR-AWTA-009 | E2 按隔离手册启动真服务，跨客户交换凭据及授权，模拟错误库、错信任、未注册通道、停发和失联。分别注入 OAuth 或 JWKS 绕过 TLS、网络明文传凭据、WTI 网络降级、IPC 进程未绑定或缺任一方验签、fd 3 重发 | 受信签发与 JWKS、TLS 对端校验、所选通道的身份与验签记录、单次保管计数、数据库和受控接收端独立观察、零泄漏与清理回执 | 同主体分用途可完成真实闭环，受控 IPC 仅限许可场景，任一通道负例均中止且不泄漏，普通入口禁发 Trace | 传输降级、无绑定或未验签的 IPC 放行、重复交付、假签、跳过原始校验、非隔离写入、共享监听或信任、生产凭据使用 |

## 11. Alternatives and disposition

| 方案 | 处置与依据 | 重新讨论条件 |
|---|---|---|
| ALT-AWTA-001 复用旧 audit、OBO 或代理服务代替用户 | 拒绝。CLM-AWTA-001 及旧历史权威均不支持扩权 | 对应权威独立更替并审查用户隔离 |
| ALT-AWTA-002 每页向 Auth 回查 grant，或只等旧票过期 | 拒绝。CLM-AWTA-002，前者改变离线模型且仍有发送竞态，后者不能即时停止 | 父契约另行变更且有真实出口顺序证明 |
| ALT-AWTA-003 来源签发可脱机复用的下载地址 | 拒绝。CLM-AWTA-003，无法控制后续撤销 | 目的地也能执行同等逐次许可和删除 |

## 12. Migration, compatibility, and rollback

1. 先固定四仓及 Broker 对接版本，联合审查后分别接受。实现时先通过隔离 bundle 与旧客户端回归，再验证零默认 grant 的迁移。未通过 E2 不准接入真实来源。
2. 真实部署、环境、具名账户与具体授权、保管和撤销演练均需另行批准。先验证可关闭全部路径，后按单客户最小集合开通。所有历史、自读、委托和专属 Inquiry 行为保持原样。
3. 紧急先隔离出口。按 CTR-AWTA-006 撤权并核对旧票界限，保留审计与停发证据。兼容回退必须先核实旧代码拒绝新 audience，且原有撤权工具仍可用。无法保证就保持关闭并前向修复。

| 阶段 | 本提案能证明或允许的上限 |
|---|---|
| Source readiness | 独立接受并进入主线后，开发和审查精确 1.18 增量源码、候选、冻结及迁移工具。冻结不改变运行实例。 |
| 隔离实栈 | 另有受控执行依据时运行合成数据的真实进程 E1/E2。不得将此专用进程称为已验证整个生产 Cut Artifact。 |
| 隔离生产 canary | 禁止。即使只在回环监听、只读或单个客户，触及生产信任、身份或数据仍属生产。需先满足 V2 相应生效及独立生产发行、保管、控制与具名授权条件。 |
| 共享生产升级 | 禁止。另由相应权威按 V2 CTR-MAFV2-011 的原顺序完成迁移、切换、九门与独立 Activation Record。不得把本次隔离运行作为生产切换、开通 Trace 或修改授权的依据。 |

## 13. Open questions

```text
OPEN_OWNER_DECISIONS = NONE
NORMATIVE_TBD = NONE
PARTIAL_SUPERSESSION = NONE
```

尚待验证的外部事实是各方对接提交、所有出口与撤权入口的覆盖证明、旧版兼容报告及可信时间界限。任一缺失均按上述门槛阻断，不得据本提案推定通过。
