---
authority_id: MINIMAL_AUTH_FOUNDATION_V6
status: accepted
accepted_by: "Codex Root under explicit owner delegation for one existing local paired owner login and one human decision only"
accepted_at: "2026-12-31T02:04:51+00:00"
accepted_proposal_head: 5c3be669e359bc15dedf64c6ac637c9f0710feb4
accepted_proposal_sha256: c3ab40737fba52b0b7a9a0d1319de128ef92cd6528fb1e14d563433624fd1857
acceptance_base: 28a15b0642f5a67146d700be6edc7fdbe5cdb1e9
independent_review: "Checker R2 PASS. Separate display, explicit authorization and original receipt recovery. No operations authorized by this record."
authority_kind: architecture
owning_repository: mayf3/auth-service
implementation_authority: contracts
scope: [identity architecture, bounded pre-cut release and hard-cut sequencing]
governed_by: []
external_authorities: []
supersedes: [MINIMAL_AUTH_FOUNDATION_V5]
superseded_by: null
owners: [mayf3]
---

# 已配对工作台的本人登录

整体纳入 28a15b0642f5a67146d700be6edc7fdbe5cdb1e9 的[完整 V5](../minimal-auth-v5/MINIMAL_AUTH_FOUNDATION_V5.md)，原件 SHA-256 为 b446456b433d6b93f2ec1c6ef7e0d9c9e5f95b304df54e0a2fbbd5085ae5262f。V5 的接受记录仅作历史。

## DEC-MAFV6-001
只在既有短期专用配对中，允许将一个已核实的单人工作台绑定为一个真人对一个激活的登录来源。签发方仍负责主动核验，登录与决定分立。

## CTR-MAFV6-001
CTR-MAFV5-001 的签收依赖整体由 AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4 承接。仅按其授权将独立登录改为受保护的关联登录。原签发进程只选一种来源，默认不启用新来源。该例外不改变通用登录、机机计量、客户、授予、九门、受众和切换次序，不授权身份迁移。

## ACC-MAFV6-001
与 ACC-HWI4-001、002 同批核对旧服务投影和实进程。要求来源不可混用，撤回后原凭据不得跨模式使用，公共接口和授权无变化。缺隔离证据即不得启用。
