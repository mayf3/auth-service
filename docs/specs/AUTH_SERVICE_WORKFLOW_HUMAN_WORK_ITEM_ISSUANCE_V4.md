---
spec_id: AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4
status: accepted
accepted_by: "Codex Root under explicit owner delegation for one existing local paired owner login and one human decision only"
accepted_at: "2026-12-31T02:04:51+00:00"
accepted_proposal_head: 5c3be669e359bc15dedf64c6ac637c9f0710feb4
accepted_proposal_sha256: c9bd77ef6c9bf30f487b84c4e9323ce15d878009fe1b73796c4c3727b309f87a
acceptance_base: 28a15b0642f5a67146d700be6edc7fdbe5cdb1e9
independent_review: "Checker R2 PASS. Separate display, explicit authorization and original receipt recovery. No operations authorized by this record."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, dedicated human work item confirmation and one restricted client]
governed_by: [MINIMAL_AUTH_FOUNDATION_V6, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V3]
superseded_by: null
owners: [mayf3]
---

# 单项签收的本人登录核验

## 1. Goal
本人在已登录的工作台原卡看原件、点一次选项。登录、阅读、通知和刷新均不能授权提交。
## 2. Scope and non-goals
同一受限装配的一个客户、域、本人、实例、激活、原件及原期限。禁止通用登录、跨客户信任、新角色、代签或密码转交。
## 3. Authority and dependencies
SUPERSEDE / CONTROLLED。按 CTR-MAFV6-001 整体纳入 28a15b0642f5a67146d700be6edc7fdbe5cdb1e9 的[完整 V3](AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V3.md)，原件 SHA-256 为 23ab99672b7b38ce8148dbd2ace4f7426b83c6eb7a83622b285fa03650ecfbf9。接受记录仅作历史。
## 4. Current State
STATE-HWI4-001。旧专用客户在单独网页完成认证。
## 5. Observations
OBS-HWI4-001。受派人在原工作台已登录，独立登录仍要求第二套凭据。
## 6. Claims and assumptions
CLM-HWI4-001。信任边界包含经独审的本人登录服务、卡片服务及其本机受保护的取证通道。仅凭客户证书、机器权限、来源地址或请求自报都不能证明本人在场。
## 7. Evidence relations
EVD-HWI4-001。OBS-HWI4-001 解释登录摩擦，不能证明已签收。
## 8. Decisions
DEC-HWI4-001。仅在明确安装新来源时，替换 CTR-HWI2-002 及其继承的 CTR-HWI-AUTH-001 第 2 项中浏览器跳转、授权码和登录源要求。使用原专用事务、S256、客户验密与服务端核验。其余装配继续执行原约定。
## 9. Contracts
### CTR-HWI4-001
安装方先核对既有工作台唯一固定本人及其与活跃主体的配对、程序版本、受保护通道对端和上述全部范围，绑定摘要。禁止按邮箱匹配、信任机器请求或让调用者指定。原双向 TLS 专用监听复用 POST /work-item/login/begin。新事务与浏览器事务分离，保持原回调登记。仅在新模式受理 POST /work-item/login/owner 的原事务号 authorizationTransactionId、state、codeVerifier 和原客户 Basic 证明。拒绝新旧模式混用和额外字段。旧客户通用入口不接此请求。
签发方主动经固定独立只读通道发出随机挑战。仅接受唯一、未过期、逐字段精确回显的本人登录证明。工作台须核对直接本机、同源、CSRF、发起时同一有效浏览器会话，并向原登录服务实时复验。证明包括挑战、主体、客户、域、实例、激活、事务、原 state 摘要、用途及至多 60 秒的截止。禁止传递密码、浏览器凭据或把关联号当授权。通道替换、主体漂移、撤权、未知一律拒绝。
同一可串行化事务锁定待核事务，重验客户、用户、S256、通道及期限，单次消费并记录隔离的专用会话、令牌族与来源审计。无浏览器授权码、通用访问票或刷新凭据。仅返回 loginRef、expiresAt。会话最长 300 秒，受原合同和安装期限约束。并发至多一成，失败不得转旧入口。
### CTR-HWI4-002
每次读或确认重验同一来源绑定和同一当前登录，使用新挑战。读仅及原项及其原键回执，无需点选或材料锁。首次展示要求当前读权、当前项归属、原题及原件匹配。查回要求本人当前读权和原单原键关联，激活已关闭或已换版仍可核账。仅确认要求实时提交资格、当前激活归属、实例、原版本、原题及原件、独立的明确点选、所选出边和材料锁全部匹配。保持原撤权顺序、当次挑战、签名寿命、原键去重、审计及撤回规则。激活变更或重入时禁止按旧选择确认。过期、失去会话或不明时停发。不得重新提交来查结果。
## 10. Acceptance
|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-HWI4-001|CTR-HWI4-001|单次与并发配对、错绑定、旧入口交叉、无效挑战和无本人会话|隔离真实服务和数据库|响应及会话、来源审计计数|仅有效配对消费一次，无通用凭据|可单凭机器权限通过、越界或混用|
|ACC-HWI4-002|CTR-HWI4-002|读、点选、重复、撤销、换稿、原键回读|隔离双向 TLS 及工作台浏览器|验签、展示和提交次数|阅览零提交，确认至多一次，拒绝跨项和失效证明|越权、重复、自动代选或返回假回执|
## 11. Alternatives and disposition
ALT-HWI4-001。直接使用通用登录票无法绑定本次原件和点选，排除。
## 12. Migration, compatibility, and rollback
无表结构或授权变更。更换时先停发，再排空，最后启用选定来源。回退先关新来源再恢复旧组合，保留原单、旧决定和审计。不可核实时只停发并核账。独审和审批独立于程序安装。
