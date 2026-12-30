---
authority_id: MINIMAL_AUTH_FOUNDATION_V4
status: superseded
accepted_by: "Codex Root under explicit owner delegation for the limited current installation and authenticated machine quota only"
accepted_at: "2026-12-30T13:46:00+00:00"
accepted_proposal_head: 8b418b6eb88b04615edea84ed134322fe415abae
accepted_proposal_sha256: d228f8a29193116726dbb3f45f0520ca69102fae7c3dd0599cc8bf6c47b171e7
acceptance_base: d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59
independent_review: "Checker R1 ACCEPT. Preserve both existing machine types and all grants. Require verified exclusive local or verified public ingress. No operation is authorized by this record."
authority_kind: architecture
owning_repository: mayf3/auth-service
implementation_authority: contracts
scope: [identity architecture, bounded pre-cut release and hard-cut sequencing]
governed_by: []
external_authorities: []
supersedes: [MINIMAL_AUTH_FOUNDATION_V3]
superseded_by: MINIMAL_AUTH_FOUNDATION_V5
owners: [mayf3]
---

# 本轮装配的固定前态

## 继承

整体继承 d1fac73b9c97870ffefdf6cd152fa7ab50b9ba59 的[完整 V3](../minimal-auth-v3/MINIMAL_AUTH_FOUNDATION_V3.md)，原件 SHA-256 为 b4c09b1f223771e0a893c1a20056ca4f27fcbc51c83852341997b35bdae2cd46。此前评审和生效信息仅作历史。原 V3 无独立生效部分。

## DEC-MAFV4-001

仅纠正本轮装配所用的旧服务运行投影，并区分实际存在的单跳边缘与经独立封闭的本机安装。原切换次序、旧服务兼容、双版本禁令、全部权限、九门与整包回退约束不变。

## CTR-MAFV4-001

CTR-MAFV3-001 中的受限配对和直接机机计数仅分别交由 AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V3 和 AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V2 整体承接。旧版固定提交不变，旧受众及其实际运行投影必须原样保留。禁从其他安装复制差异或给未具备该前态的安装扩大准入。只允许独审通过的固定制品。原部署与接入许可仍需独立核证，未满足条件的入口不得激活。

## ACC-MAFV4-001

沿用 ACC-MAFV3-001 的全部方法和失败判据，另核实运行投影与授权快照逐项相同、两类合法机器调用均保留、恢复入口前已撤销本机隔离和恢复原限额。任一漂移均阻断。本稿及两份子契约同批核准、原子回链后才可实施。
