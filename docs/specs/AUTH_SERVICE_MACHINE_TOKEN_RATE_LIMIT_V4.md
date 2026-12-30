---
spec_id: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V4
status: accepted
accepted_by: "Codex Root under explicit owner delegation for increasing authenticated machine capacity only"
accepted_at: "2026-12-30T15:12:30+00:00"
accepted_proposal_head: 04ce59c609fd291046c83b98b486de4849a98821
accepted_proposal_sha256: 9d3e5e07dfd846d63df19d6a26a0555c2c3654d532009713bb108702f6966df0
acceptance_base: 7ccc8540f4d9b5276cf71d9a7547813d1d308169
independent_review: "Checker R1 ACCEPT. Verified client budget only, all failure ceilings, grant rules and pairing constraints preserved."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, quota isolation for authenticated direct machine token requests]
governed_by: [MINIMAL_AUTH_FOUNDATION_V5, AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V3]
superseded_by: null
owners: [mayf3]
---

# 已认证机器客户的窗口容量

## 1. Goal
使原直接客户在固定周期内完成既有受权操作。
## 2. Scope and non-goals
只调整验密后的每客户容量。安装范围、来源防护与权限不变。
## 3. Authority and dependencies
SUPERSEDE / CONTROLLED。整体继承 7ccc8540f4d9b5276cf71d9a7547813d1d308169 的[完整 V3](AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V3.md)，原件 SHA-256 为 edf1e02f73793bdbca31b6beea788571ad2d2986a4bf7ab0d6a3f591c46e621b。作为 CTR-MAFV5-001 委托的同一计数规则之唯一整体后继，原生效和评审信息仅作历史。保留全部上级条件。
## 4. Current State
STATE-MRL4-001。每个已认证客户的旧定额为每 900 秒 300 次。
## 5. Observations
OBS-MRL4-001。2026-12-30 经两端核账，同一调用方 14 轮每轮 14 笔登记均分别验密成功。
## 6. Claims and assumptions
CLM-MRL4-001。若每 30 秒一轮，仅此负载每 900 秒即 420 次。
## 7. Evidence relations
EVD-MRL4-001。签发与接收记录逐笔关联，196 对 196。支持上述容量下限推算，不能证明未来峰值。
## 8. Decisions
DEC-MRL4-001。只调整这一处已验密定额，不对个别客户特判。
## 9. Contracts
### CTR-MRL4-001

完整保留 CTR-MRL3-001 与 CTR-MRL3-002 的全部约束，将后者的已验密请求上限改为每规范客户滚动 900 秒 1500 次。第 1501 次拒绝。每来源 5 次失败额度、并发和排队、冷启动等待、人类登录限流、原生授权和回退均不变。
## 10. Acceptance

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-MRL4-001|CTR-MRL4-001|沿用 ACC-MRL3-001、002 全部方法，首客超限点改为第 1501 次|同一固定装配与原生验密器|两客户签发数、响应、窗口边界及拒绝回读|验密成功后第 1501 次拒签，次客独立，未验密失败第 6 次仍受阻|未验密放宽、额度串用、任何其他行为变化|
## 11. Alternatives and disposition
ALT-MRL4-001。维持原额度无法满足已观测的固定请求量。
## 12. Migration, compatibility, and rollback
同一受限安装。复核未启用旧候选、原配权限和回退后才准切换。禁止重复授予首次启动标记。
## 13. Open questions
无。
