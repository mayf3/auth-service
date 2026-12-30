---
spec_id: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V2
status: superseded
accepted_by: "Codex Root under explicit owner delegation for the limited current installation and authenticated machine quota only"
accepted_at: "2026-12-30T13:46:00+00:00"
accepted_proposal_head: 8b418b6eb88b04615edea84ed134322fe415abae
accepted_proposal_sha256: 69e96da5b6c12fa9d23c37bda7df9e8860784a586529e89d53cedf0e982491c4
acceptance_base: d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59
independent_review: "Checker R1 ACCEPT. Preserve both existing machine types and all grants. Require verified exclusive local or verified public ingress. No operation is authorized by this record."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, quota isolation for authenticated direct machine token requests]
governed_by: [MINIMAL_AUTH_FOUNDATION_V4, AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V1]
superseded_by: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V3
owners: [mayf3]
---

# 机机限额的入口前态

## 1. Goal
让确已隔离的本地直连沿用同一套已认证机机计数。
## 2. Scope and non-goals
仅限 CTR-MAFV4-001。没有任何修改或停用公共入口的操作授权。
## 3. Authority and dependencies
SUPERSEDE / CONTROLLED。整体纳入 d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59 的[全部 V1](AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V1.md)，原件 SHA-256 为 817b0536aa69d0de4619307f2a9cedaa58a6f0ee1854a48c49c96d783885ed7a。原生效与评审记录仅作历史。继续服从公共托管协议。
## 4. Current State
STATE-MRL2-001。回环监听与入口封闭是两种不同事实。
## 5. Observations
OBS-MRL2-001。2026-12-30 只读核对第 3 节契约、入口清单和启动状态。未运行的转发器仍可自动恢复。
## 6. Claims and assumptions
CLM-MRL2-001。仅凭失败日志无法断定本机独占。
## 7. Evidence relations
EVD-MRL2-001。该观察支持拒绝把失败日志当成可信安装证据。
## 8. Decisions
DEC-MRL2-001。保留单一公共入口的原校验。只在另有独立证明全部公共路径被排除时允许本机专用安装，不能自动在两种模式间切换。
## 9. Contracts
### CTR-MRL2-001

仅为 CTR-MRL-001 第 1 项提供互斥的本机专用前态。它不声称存在固定公共 Host 或可信一跳。由受信安装方在启动前提供具备同等代次、实际监听、唯一私有 Host、有效期及防替换约束的专用记录，绑定独立核准的完整入口清单与封闭凭据摘要。不得由 HTTP 输入、普通开关或失败推断产生。保留其余三项、两层数值、计数、拒绝、错误及审计要求。

必须有明确的独立运维授权、可核原配置与回退，实证原入口无在途、已停且不能自动恢复、所有其他外部路径均已排除。清单与实际矛盾未解时不得使用。受控变更互斥及有效期须覆盖安装、计费和签发，任何入口变更前先撤销本模式，确认无在途、原限额和公共单跳信任已恢复后才可重开。不得用周期巡检替代先撤销。进程重启重新核证。

激活时及每次授权、扣量与签发前重验同一受信状态。仅本机模式下不得以任何转发头选择令牌请求的来源桶，来源不明归入原单一降级桶。所有带代理头的请求均不获私有额度。证据过期、出错、变更或被撤销立即作废并告警，原请求不得借此获得额外额度，未决签发按原拒绝规则处理。不能用停用公共路径作为部署前提强加给其他服务。
## 10. Acceptance
|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-MRL2-001|CTR-MRL2-001|在原两类限额用例加入封闭、未封闭、转发伪装、过期、撤销及恢复顺序核对|原独立实进程及已授权的目标部署前检|脱敏入口证据、旧配置摘要、计数分类、拒绝与回退顺序|仅受证直连独立计数，其余保留来源限额|把失败当作封闭、宽限、错误签发、公共路径同时启用或任一原验收回退|
## 11. Alternatives and disposition
ALT-MRL2-001。仅看回环地址或 Host 会错认转发，排除。
## 12. Migration, compatibility, and rollback
原验收仍全部保留。按 CTR-MAFV4-001 同批核准，在开放任何入口前恢复原限额与原制品，保留已成立的审计。
