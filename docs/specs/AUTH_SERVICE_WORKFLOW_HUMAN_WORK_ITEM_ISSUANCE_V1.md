---
spec_id: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V1
status: superseded
accepted_by: "Codex Root as expressly delegated maintainer for dedicated human work items"
accepted_at: "2026-12-30T09:59:28.533205+00:00"
accepted_proposal_head: 39df1c9eabb3c66505d510fd8a2416741a46e59a
independent_review_sha256: 039c112eec11c972878c9bd6c898b82f8c8e00db13a6592ac21407ffe02b61dd
acceptance_base: 4d3d8693d5004461db24be716defdbc56cdde48e
acceptance_scope: "Only the dedicated attestation and confirmation contracts after merge to main. No general grants, live client or deployment."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - purpose-bound human work item attestations and single-choice confirmations
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V2
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
external_authorities: []
supersedes: []
superseded_by: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V2
owners:
  - mayf3
---

# 真人任务的身份见证与单次确认

## 1. Goal

让一个已配对的服务端客户证明当前登录者身份及其一次明确选择。身份见证、本人确认、流程迁移和业务验收分别取证。

## 2. Scope and non-goals

仅覆盖 Auth 登录关联、专用签发、只读核证适配、幂等约束、审计和配对测试。资源方决定资格、任务可见性、选项和提交结果。交互方负责原题展示和点击原件，材料方负责版本锁和结果验收。无身份登记、通用授权、生产配置、代签、外部动作或新审批流程。对端要求仅是本仓的接入条件。

## 3. Authority and dependencies

按[开发治理 V2](AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2.md) 采用 NEW / CONTROLLED / EXEC_PLAN，先独立评审精确版本，获授权接受并合入主干后才可在含本契约的基线上实施。只采用既有用户根、客户、签名和撤销机制。

保留 [MAF V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md) CTR-MAFV2-001、003、004、010、011、V0 机器与代理合同、[通用真人规范](../contracts/minimal-auth-v1/claims-and-profiles.md) §§3–4、11 和[授权表规则](../contracts/minimal-auth-v1/grants-and-audiences.md) §§7–9。通用真人仍为 `principal_type=user`、`token_use=access` 且无 scope。目标通用受众仍禁真人。保持冻结合同、注册表、Grant、九门及生效记录原样。新增入口属于 `CUT_INTRODUCED_SURFACE`，不得提前部署。

## 4. Current State

STATE-HWI-001。通用登录与签名已有合同。专用客户、资格、原件、交互与撤权的实际配对须在启用前单独证明。

## 5. Observations

OBS-HWI-001。基线 `4d3d8693d5004461db24be716defdbc56cdde48e` 的登录交换事务创建会话并记录审计。现有[受众表](../../contract-bundles/minimal-auth-v1/audience-registry.json) 中 `scope_namespace=workflow` 唯一行的 `human_access_enabled=false`。

## 6. Claims and assumptions

CLM-HWI-001（SUPPORTED）。已登录本身不能证明有权处理任务或曾作出选择。不得由既有程序推导签发授权。

## 7. Evidence relations

EVD-HWI-001。第 3 节与 OBS-HWI-001 支持该限制，无实际签收或部署结论。

## 8. Decisions

DEC-HWI-001。定义独立 `hwi/1` 签名见证。只在绑定客户的受限通道内核实主体和原选择，不能作为单独的访问凭据。签名体内 `scope` 仅区分所见证的操作，不能请求、登记、交换或解释为 OAuth Scope。不得接入通用 Token、Refresh、代理和授权校验入口。

## 9. Contracts

### CTR-HWI-AUTH-001　签发前提与撤权

首次及每次签发都须同时满足以下条件。缺失、过期、冲突或不可核实均拒签。

1. 只配对一个已有机密客户、原登录受众、目标受众、域、允许的见证用途、客户证书指纹与有效期。部署核准值由服务端固定，不接受请求覆盖或通配。双向 TLS 验证信任链、对端身份、有效期和指纹，禁止早期数据、转发头代证及仅凭持有见证访问。轮换先阻断旧配对和连接，再启用新配对。无配置默认拒绝。
2. 复用[登录合同](../contracts/minimal-auth-v1/human-session-refresh.md) §§3–5 的授权码、PKCE S256 和令牌端点 `client_secret_basic`。仅为已配对客户在原成功兑换事务内把 `authorization_transaction_id` 与用户、客户、会话、原受众、客户版本及原登录票到期时间绑定于既有审计。两接口均须唯一 `X-HWI-Login-Ref`，取上述事务 UUID，仅作索引。通过独立只读适配器核对原回调的 state 校验、当前客户会话与唯一成功兑换记录的同一事务绑定。重验客户通道、活跃用户、客户版本、会话、令牌族及原受众许可。禁止按账号猜测、单独使用索引、通用令牌换证、继承旧会话或刷新延长见证。
3. 仅从预先配对的受保护只读适配器读取资源方当前资格。适配器由安装方固定，禁止接受请求指定目标。Auth 为每次调用生成至少 128 位随机挑战。响应须精确回显挑战、用户、客户、单域及用途，并提供当前正整数 `grant_epoch`、有效截止和该用途的准入结论。只接受资源方当次核实的域启用、有效未继任真人和客户限定读权，提交还须具备同客户提交资格和部署许可。禁止通过受保护任务列表引导首签、读取资源库、使用旧缓存或请求自报。适配器只读指定主体及本次必要绑定，不授予列表或全库读权。

用户、会话、客户、来源许可、配对或资格撤销时，先阻断新签发，与在途签发在提交点确定顺序。撤销先行则拒签。签发先行则须由资源方在读写点复核当前权限和代次。撤权方查证受影响旧代次失效后才可确认完成。不得复活旧证。顺序或撤权结果不明时保持停发待核。无配套撤权保证不得启用。

### CTR-HWI-AUTH-002　身份见证

`POST /work-item/attestations` 只收 JSON `{domainId}`，成功只返 `{work_item_attestation,expires_in}`。见证为紧凑签名串，期限为正整数秒。仅供受限真人任务入口的唯一 `Work-Item-Attestation` 头。资源方须核实受限通道客户与 `client_id` 一致、受众和资格，拒绝混入 Authorization、普通令牌、旧版见证或未知用途。

两种见证使用既有 RS256、可信 JWKS 及匹配的 `kid`。公共字段仅含 `iss,sub,aud,client_id,principal_type,version,domain_id,grant_epoch,jti,iat,nbf,exp`。沿用冻结签发者。单字符串 `aud` 固定为 OBS-HWI-001 所指基线行的 `audience_id`，不得动态改指。两者均为 `principal_type=human`、`version=hwi/1`。主体、域、任务及流转标识为小写规范 UUID，客户为 1–96 位可见 ASCII，代次为无损正整数。签发方为两者各生成唯一的 16–128 位可见 ASCII 标识。整数秒满足 `0 < nbf = iat ≤ now < exp ≤ iat + 60`，不晚于全部来源及证据到期时间。

身份见证仅追加 `type=work_item_attestation`、`token_use=workflow_work_item_human`、`scope`。读仅为 `workflow.work_item.read`。只有第 003 条配对确认才用 `workflow.work_item.read workflow.work_item.submit`。次序和单空格严格固定。不得添加字段、扩大读权或单独提交。

### CTR-HWI-AUTH-003　一次本人交互和精确选择

`POST /work-item/confirmations` 只收 JSON `{domainId,activationId,transitionId,expectedStateVersion,action_digest,materialLockId,interactionRef}` 及唯一 `Idempotency-Key`（1–128 位可见 ASCII）。成功返回第 002 条配对身份见证和 `work_item_confirmation` 紧凑签名串，后者只供该次提交的唯一 `Work-Item-Confirmation` 头。除各自的 `jti` 外公共字段一致。

`interactionRef` 只定位受信交互原件。由独立只读适配器核实同一登录、客户、原题及所示后果，明确点选须经同源与 CSRF 校验，并绑定一次性随机挑战、原激活、版本、选择、原键和动作摘要。挑战须在展示时生成，绑定当前会话且未过期。请求自报、程序调用、旧页面、仅登录或打开卡片均不签。

仅接受资源方当前准入的固定选项。从受信原题重算以下数组的 RFC 8785 规范 UTF-8 字节 SHA-256，必须与点选和请求的 `action_digest` 一致。UUID 和摘要为小写规范串，版本及代次在数组中为无前导零十进制串。后四项使用本次冻结输入。提交摘要对应同法规范的提交 JSON。

```json
["hwi/1","domainId","principalId","grantEpoch","instanceId","definitionVersionId","visitId","activationId","stateVersion","transitionId","effect","entityId","revision","sha256","submissionDigest"]
```

上式的字段名表示相应值，仅首项为常量。确认体在公共字段外仅含 `type=token_use=work_item_confirmation` 和下列字段，禁止 scope、正文或扩展字段。

```text
activation_id workflow_instance_id definition_version_id node_visit_id transition_id
expected_state_version idempotency_key action_digest material_lock_id
entity_id revision sha256 submission_digest
```

状态版本为正 i32，摘要为 64 位小写十六进制。仅无提交内容时 `submission_digest=null`。材料锁和原键由确认另行绑定，不进入 `hwi/1`。按资源方可信原题区分两类出边，无法判定则拒签。

- 明确无原件的出边免锁，不调用材料方验锁。请求 `materialLockId=null`，确认的 `material_lock_id,entity_id,revision,sha256` 全为 null。夹带锁号或任一原件值均拒签。
- 关联原件的出边须先由材料方有条件锁定。请求与确认锁号必须为同一非零 UUID。按材料方独立验锁结果核对锁号、单域、激活、原件三元组（原题实体字符串、十进制修订串、摘要）、动作摘要和原键。只接受 `held_until_reconciled`，拒绝缺项、只读快照、临时租约和超时自动释放。资源方写点再验。签名到期或响应丢失均不解锁，只有材料方核实原键已提交或明确回滚且无迟到效果才释放。

### CTR-HWI-AUTH-004　一次性、失败与留痕

按 `(sub,idempotency_key)` 固定完整确认语义，同一交互只能签一次。只为此类成功签发审计增加局部唯一索引，分别保护主体与原键组合、交互挑战、签发者与确认号组合，原子持久消费事实及签发审计，提交后才返回。并发或重启后同键、异键复用同一挑战、同键换域换客户或改任一字段均不得再签。资源方按 `(iss,jti)` 消费确认。确定拒绝也可能有原命令回执，不能视作激活已关闭。

拒绝多值、未知字段与类型错误（400），未认证 401，缺资格 403，冲突或陈旧 409，证据不可核或结果未知 503。响应禁缓存。未决只按原键和本人当前读权查资源方回执，未找到不证明未执行，禁止自动重签、换键或重做外效。签发审计仅保留去敏主体、客户、域、代次、交互、原键、激活、动作摘要、确认号、时限、结果及关联标识，查回和去重事实的保留期不得短于原命令，未决不得删除。禁存明文凭据、签名和原文。

## 10. Acceptance

以下均为未来隔离验收。固定双方代码、向量、配对版本与结果。合成交互与本人点选分列。

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-HWI-AUTH-001|CTR-HWI-AUTH-001|首次签发，换通道、登录、客户或域，分别移除来源许可、配对、资格读证，重放挑战，交换撤权与签发顺序后重授|隔离签发方及资源方|脱敏来源、客户、资格、撤销顺序和代次|三项齐备可首签，缺一拒签，撤权后旧证不可读写|循环首签、旧代次复活或未核销即确认撤权|
|ACC-HWI-AUTH-002|CTR-HWI-AUTH-002|专用读、提交、通用入口交叉测试，混头、旧版、错时、错用途及冻结包差异检查|独立测试密钥和真实双方验签器|字段、寿命、路由结果|只读不能提交，专证不串用|通用 Human 增权或越界|
|ACC-HWI-AUTH-003|CTR-HWI-AUTH-003|本人点选，比较无原件全空与夹锁、有原件有效锁与缺锁、全零 UUID、临时租约、换版，另测无点击及旧表单|隔离交互、签发、材料与资源服务|交互绑定、摘要、验锁次数与顺序、原生事件|无原件全空零验锁，有原件非零有效锁双验，各仅放行精确一次选择|错配签发、提前解锁、自报点击或代签|
|ACC-HWI-AUTH-004|CTR-HWI-AUTH-004|双进程并发、拒绝、丢响应后重启并查原键|隔离持久库与真实回执接口|签发记录数、确认号、命令与拒绝回执|至多一签一次迁移，未决留核账|重复签发、丢单、泄密或误判交付|

## 11. Alternatives and disposition

ALT-HWI-001。直接扩展通用真人权限会改变所有既有消费者的信任边界。复用求助问题签名又缺原激活、出边和原键绑定。两者均排除。

## 12. Migration, compatibility, and rollback

先在隔离真实进程核对两端、只读适配、通道、审计唯一性和撤权。遵守 CTR-MAFV2-011 的固定顺序。既有面迁移和零旧流量观察达标后才可切换，端点核验后才能启用配对客户，主干复验与九门记录另证。禁止双协议发布、逐请求降级或预先生效。审计索引采用只增迁移，先核对目标行无冲突，失败保留原记录且不启用。未配对默认关闭。回退停新签发、核销旧代次、保留原键、审计与未决锁，按原权威整包回退。保留有权查回路径，缺失时留待核，禁止重签重做。本稿不授权部署、客户登记、迁移执行或生产写入。

## 13. Open questions

无待定协议选项。实际配对和运行证据属于启用条件。未完成独立评审、授权接受与主干合入前，无实施权限。
