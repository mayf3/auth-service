---
spec_id: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V2
status: superseded
accepted_by: "Codex Root under explicit owner delegation for this limited pre-cut pairing and authenticated machine quota only"
accepted_at: "2026-12-30T12:45:54+00:00"
accepted_proposal_head: d8e935f2242909be696f12472665099dc2df2c5f
accepted_proposal_sha256: 4908fbe034ae96476c6ba27f7964b44acc546a97ef8e6d4e0f908f96d102d4fa
acceptance_base: f88c684861491b0baff2811dfb7ca68628501583
independent_review: "R2 PASS. CTR-MRL-001/002 retain public and indeterminate-origin limits and require bound transport and authenticated client facts. Dedicated work-item pairing only. No deployment, general grant or global cutover."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, dedicated human work item confirmation and one restricted client]
governed_by: [MINIMAL_AUTH_FOUNDATION_V3, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V1]
superseded_by: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V3
owners: [mayf3]
---

# 专用签收客户

## 1. Goal
仅为一个专用客户证明本人身份与当次点选。
## 2. Scope and non-goals
只含专用登录、配对、见证和撤销，不扩大通用真人权限。
## 3. Authority and dependencies

按 SUPERSEDE / CONTROLLED 整体纳入基线 `f88c684861491b0baff2811dfb7ca68628501583` 的[完整 V1](AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V1.md)，原文件 SHA-256 为 `6c4f73603966a6f6438d0a92a1b25d84d02785d9f638d05d28eedc6b03e87986`。按该提交继承全部正文、四项契约和验收，生命周期及原评审只作历史。

## 4. Current State
STATE-HWI2-001。两基线的受众表和签发入口不相同。
## 5. Observations
OBS-HWI2-001。2026-12-30，第 3 节主干及 CTR-MAFV3-001 旧版源码，静态核对旧基线合同包 1.12.0 和本仓签发模块的 1.18.0 钉选。
## 6. Claims and assumptions
CLM-HWI2-001。版本号不能证明可安全互换，须逐项钉选。
## 7. Evidence relations
EVD-HWI2-001。以上观察支持该判断，未证明现网配对或部署。
## 8. Decisions
DEC-HWI2-001。仅在[CTR-MAFV3-001](../contracts/minimal-auth-v3/MINIMAL_AUTH_FOUNDATION_V3.md) 边界内，允许本轮早于统一切换独立配对。相应调整继承的 §§2–4、9 第 001 条的客户登录来源与 §12 时序及验收。其余场合仍执行原要求。保留两种 `hwi/1` 专头、原题、当次本人点选、挑战、锁、签名寿命、代次、唯一消费、原键查回和撤权顺序。专证不产生流程或业务成功。

## 9. Contracts
### CTR-HWI2-001

旧装配只认上述旧基线原生 1.12.0 冻结包。须同时匹配源码包摘要 `b499ac82cfecc34ed181161f1e642c0497f3f780b8c4e7b91af307a55ffb6a80` 与重算运行摘要 `131105f186688f6020aa3bae56f551ca1762b2a2cd31c29d07e97e7a4244e212`，核对签发者、密钥信任及唯一见证目标与 V1 一致。禁止版本探测回退，主线 1.18.0 钉选不变。原模式与通用入口不切换。旧装配须有原生可信登录能力，否则停发。

仅准为一个新机密客户受控登记唯一精确回调及不可逆凭证验证值，固定客户版本、单域、用途、接收方、双向 TLS 对端与期限。先核对空前态、唯一性和授权，经受限操作者用固定版本一次事务登记并审计，原键同值只回读，冲突拒绝，未知先核账。禁借其他客户或受众、授予通用 Human、写机器授权或更改已有登记。秘值只经受控通道一次交接，禁止记录。任何前提变化停发，按原第 001 条撤权，保留原事实。

### CTR-HWI2-002

复用授权事务、授权码、会话、令牌族和审计。仅专用入口受理本客户。资源受众外键只引用见证收件方，不登记或使用任何通用受众许可。真人仅在受信 Auth 原点认证。绑定原客户、回调、原登录事务和主体，核对 state、同源、CSRF、S256 和机密客户证明。一次短期码仅限该客户在受限通道兑换，原子消费并记录专用会话及来源截止。有效期不得超过原登录合同限制。只返回不具授权语义的关联引用，绝不签发通用访问或刷新凭据。专用和通用事务、码、会话不得互用。

此配对以当前有效专用登记和仅本次会话替代通用来源受众许可与原登录票，签发点重验原始绑定、版本、未撤销状态和截止，沿用独立资格、登录回调及点选验真。缺任一项、无法确定撤销顺序或任何通用许可存在均停发。不得仅凭登录、受信客户或关联引用确认。

## 10. Acceptance

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-HWI2-001|CTR-HWI2-001|错包、重登、漏配、轮换与回退|固定旧版隔离库和客户|摘要、登记及授权差异|唯一配对或停发|跨版本兼容放宽、通用增权或旧证复活|
|ACC-HWI2-002|CTR-HWI2-002|登录、错配、未点选、同键并发与撤销竞态|独立实进程和原资源验签器|脱敏会话、单次签发、原键回执|正确点选至多一签，其余拒绝|跨用、重签、凭据入日志或误认交付|

## 11. Alternatives and disposition
ALT-HWI2-001。复用他人登录许可或全仓升级都会改变本次授权外的边界，排除。
## 12. Migration, compatibility, and rollback

同批生效和整包回退遵循 CTR-MAFV3-001。未完成独立审查、授权接受与合主前不实施，本文不代替操作授权。

## 13. Open questions
无待定协议选择。上线条件须另行实证。
