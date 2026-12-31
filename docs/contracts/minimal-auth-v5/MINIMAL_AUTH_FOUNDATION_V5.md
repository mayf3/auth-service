---
authority_id: MINIMAL_AUTH_FOUNDATION_V5
status: superseded
accepted_by: "Codex Root under explicit owner delegation for authenticated machine quotas on this installation only"
accepted_at: "2026-12-30T14:48:16+00:00"
accepted_proposal_head: 98619a18dc5342d888de47fcaf1cc90e338e1f29
accepted_proposal_sha256: bb47c4c0e85b15317b7405751eb6c6e44b14ad3c5911ff8ae171ee1260c9bbf6
acceptance_base: 416d4431f6e52ad15d64ee501629b1cf0494af58
independent_review: "Checker R2 ACCEPT. Native client verification, fail-only source reservations and a guarded restart window. No production operation authorized."
authority_kind: architecture
owning_repository: mayf3/auth-service
implementation_authority: contracts
scope: [identity architecture, bounded pre-cut release and hard-cut sequencing]
governed_by: []
external_authorities: []
supersedes: [MINIMAL_AUTH_FOUNDATION_V4]
superseded_by: MINIMAL_AUTH_FOUNDATION_V6
owners: [mayf3]
---

# 单服务的直接机器请求计数

整体纳入 416d4431f6e52ad15d64ee501629b1cf0494af58 的[完整 V4](../minimal-auth-v4/MINIMAL_AUTH_FOUNDATION_V4.md)，原件 SHA-256 为 751fa5317c9ab180c484f2631ecb03d742f022811660cf6e70fb0ade38cca6f9。原生效记录仅作历史。V4 无剩余独立生效部分。

## DEC-MAFV5-001

仅改变本次固定装配的直接机器请求计数。客户身份由原生认证决定，网络来源只承担失败限流。取消用外部拓扑复证换取客户额度。

## CTR-MAFV5-001

CTR-MAFV4-001 的限流依赖全部改由 AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V3 承接。仅依此替换机机分桶所需的公私入口判定、额度、错误及对应验收。公共用户入口、可信代理边界、安装投影、旧客户、全部授予、专用配对 V3、九门与整包回退要求不变。未选用本装配不得自动启用新额度。

## ACC-MAFV5-001

沿用 ACC-MAFV4-001 的固定制品实进程对照，入口互斥证明替换为 ACC-MRL3-001、002。核对原服务投影、两类合法主体、公共登录、旧接口、回退结果与新版启动证据，除核准差异外任一漂移即失败。与新限流契约同批独审、授权接受、回链合主，生产切换另核。
