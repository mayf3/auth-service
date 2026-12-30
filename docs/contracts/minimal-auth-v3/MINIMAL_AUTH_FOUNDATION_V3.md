---
authority_id: MINIMAL_AUTH_FOUNDATION_V3
status: superseded
accepted_by: "Codex Root under explicit owner delegation for this limited pre-cut pairing and authenticated machine quota only"
accepted_at: "2026-12-30T12:45:54+00:00"
accepted_proposal_head: d8e935f2242909be696f12472665099dc2df2c5f
accepted_proposal_sha256: 7fbb93605e86eda235df540b9e85b98c727b19f861ba772777f13d7d03a87e5d
acceptance_base: f88c684861491b0baff2811dfb7ca68628501583
independent_review: "R2 PASS. CTR-MRL-001/002 retain public and indeterminate-origin limits and require bound transport and authenticated client facts. Dedicated work-item pairing only. No deployment, general grant or global cutover."
authority_kind: architecture
owning_repository: mayf3/auth-service
implementation_authority: contracts
scope: [identity architecture, bounded pre-cut release and hard-cut sequencing]
governed_by: []
external_authorities: []
supersedes: [MINIMAL_AUTH_FOUNDATION_V2]
superseded_by: MINIMAL_AUTH_FOUNDATION_V4
owners: [mayf3]
---

# 单次切换前配对

## 范围与继承

本稿整体承接 `f88c684861491b0baff2811dfb7ca68628501583` 的[完整 V2](../minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md)，原文件 SHA-256 为 `18d2a7644cd76a731fac67296aa89d55e209b675bb3999ad3304b2c0c254c53c`。按该提交原件逐字纳入全部规范、冻结对象、验收和依赖。已完成的 V1→V2 转换及当时的评审坐标只作历史。下述决定是继承后唯一语义变化，V2 不残留独立生效片段。原依赖方仍受原约束，不能凭此给其他入口提前发版。

## DEC-MAFV3-001

只对下列封闭发布调整继承的 DEC-MAFV2-004/005、CTR-MAFV2-002/011 及对应验收中的制品限制和首次可用顺序。冻结对象、机器及委托协议、通用真人权限、九门、原生效投影与记录、零旧流量窗口、迁移顺序及整包回退原义不变。此发布不完成任何切换门。CTR-MAFV2-004 仍要求实施依据来自已接受的子契约。

## CTR-MAFV3-001

仅本轮允许在 `c21823e18058aa590244c21c2e06c727dd0216d6` 的既有服务上装配一次受审增量。仅含 `AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V2` 的隔离客户、专用登录、见证与必要审计索引，及 `AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V1` 的既有直接机机签发分桶。允许同一进程内隔离专用入口，但一般入口的模式、全部客户与协议、旧版独有接口、授予、路由及输出均保持，限流键按后者裁定。禁止整仓覆盖、双版本择路、请求降级、引入其他切换期入口或新通用权限。主线不得恢复已移除路由。两项必须来自含有效契约的实施基线，旧提交只作装配输入。不得在旧基线上绕开评审开发。

先冻结旧制品、授权与配对前态，核实可回退，核准固定差异并验证隔离实进程，复核在途与回执安全，才可按本轮授权切换并逐项回读。无配对停发。失败或结果不明立即停新签、保留审计和待核锁，撤销新增配对并核证在途旧证失效，整包恢复原制品与限额，原键核账。不得回滚已完成操作、复活撤权或重发未知效果。例外在本轮回退或正式切换时终止，不能续用于下一版。

## ACC-MAFV3-001

对 CTR-MAFV3-001，以精确基线和候选制品作独立隔离对照，保留脱敏差异、路由矩阵、客户和模式、回退回读及生效记录前后摘要。仅两个核准变化可通过。任一旧客户、旧版独有接口、公共限额、旧模式或授权漂移，越过九门，或无可核回退即失败。

本稿与两份子契约须同批独审、授权接受、原子回链并合主，维护本仓权威索引。此前原权威完整生效。本稿不直接授权实现、注册、上线或生产写入。
