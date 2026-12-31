---
spec_id: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V3
status: superseded
accepted_by: "Codex Root under explicit owner delegation for the limited current installation and authenticated machine quota only"
accepted_at: "2026-12-30T13:46:00+00:00"
accepted_proposal_head: 8b418b6eb88b04615edea84ed134322fe415abae
accepted_proposal_sha256: bb8608253c0fb336f13f6961f11e24702cf288a07ca48335c55868ba86c05ce5
acceptance_base: d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59
independent_review: "Checker R1 ACCEPT. Preserve both existing machine types and all grants. Require verified exclusive local or verified public ingress. No operation is authorized by this record."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, dedicated human work item confirmation and one restricted client]
governed_by: [MINIMAL_AUTH_FOUNDATION_V4, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V2]
superseded_by: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4
owners: [mayf3]
---

# 专用签收的现网前态核对

## 1. Goal
让专用签收保持既有机机客户的准入和原来的单次授权边界。
## 2. Scope and non-goals
仅本轮旧服务。禁止改写受众、授予、生产登记或登录信任来适配候选。
## 3. Authority and dependencies
SUPERSEDE / CONTROLLED。在 CTR-MAFV4-001 下整体纳入 d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59 的[全部 V2](AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V2.md)，原件 SHA-256 为 554e4893d1dc1ce3bf7da56a1f122d7241ac1a4b08761132bebe00f12c08ba8a。原生效与评审记录仅作历史。
## 4. Current State
STATE-HWI3-001。源码包相同，旧制品运行投影不同。
## 5. Observations
OBS-HWI3-001。2026-12-30 只读比对第 3 节的旧版构建结果、安装投影与持久受众。目标受众的主体类型及注记存在既有差异。
## 6. Claims and assumptions
CLM-HWI3-001。只核版本与源码会遗漏机器客户兼容问题。
## 7. Evidence relations
EVD-HWI3-001。逐字段与摘要比对支持该判断，未证明真人已点选。
## 8. Decisions
DEC-HWI3-001。唯一生产钉选为已核实的原有投影。保留原登录、见证、单次消费、锁、审计和撤销合同。
## 9. Contracts
### CTR-HWI3-001

仅替代 CTR-HWI2-001 与相应验收的旧服务运行摘要。保留原源码包摘要、原生版本、原始构建摘要校验和主线约束。构建输入为未改动的旧提交。生产安装前、专用登记与签发时，仅接受运行投影重算 SHA-256 为 95c78a82551536d9d1b8406c3f87bb14c53db53ea8ef943c60071316298bca28，声明摘要与之相符的旧制品。原始构建摘要只作来源核验，不再允许以它激活旧装配。禁止双摘要择路。

相对原构建，只允许既有唯一见证目标的主体集合为 agent、service 及其原说明差异。安装前逐项比对，运行中仍严格比对持久受众及授权。通用真人入口继续关闭对该受众的准入。任何失配停发，不改写任何投影或授权。禁止输出或提交私有制品、说明原文和身份。
## 10. Acceptance
|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-HWI3-001|CTR-HWI3-001|重算原构建与实际投影，对比全量差异及持久受众。验证错包、原包、漂移拒绝与原有两类主体兼容|固定旧版私有装配及原独立验收环境|摘要、差异类别、授权前后计数及停发结果|只接受指定投影，既有权限无变化|错配放行、通用真人增权、丢失既有客户或泄露私有内容|
## 11. Alternatives and disposition
ALT-HWI3-001。用原构建覆盖现网将移除全部既有服务类主体，排除。
## 12. Migration, compatibility, and rollback
保留原全部验收，在同一受控批次内核准。沿用 CTR-MAFV4-001 及原限量撤销和回退规则。
