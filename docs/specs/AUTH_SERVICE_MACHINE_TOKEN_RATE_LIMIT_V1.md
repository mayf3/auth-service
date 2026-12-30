---
spec_id: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V1
status: superseded
accepted_by: "Codex Root under explicit owner delegation for this limited pre-cut pairing and authenticated machine quota only"
accepted_at: "2026-12-30T12:45:54+00:00"
accepted_proposal_head: d8e935f2242909be696f12472665099dc2df2c5f
accepted_proposal_sha256: 0e289835ac66a72c4c7af88f3a503c4e214ee27246b392dc90fe3fe2ad23165e
acceptance_base: f88c684861491b0baff2811dfb7ca68628501583
independent_review: "R2 PASS. CTR-MRL-001/002 retain public and indeterminate-origin limits and require bound transport and authenticated client facts. Dedicated work-item pairing only. No deployment, general grant or global cutover."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, quota isolation for authenticated direct machine token requests]
governed_by: [MINIMAL_AUTH_FOUNDATION_V3, AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: []
superseded_by: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V2
owners: [mayf3]
---

# 直接机机签发限额

## 1. Goal
隔离已获准直接机机客户的既有签发额度。
## 2. Scope and non-goals
只改变已证实私有直连的计数归属，保留公共限流、客户协议和原权限。
## 3. Authority and dependencies

按 NEW / CONTROLLED。基线 `f88c684861491b0baff2811dfb7ca68628501583`，旧制品见 CTR-MAFV3-001。按[公共入口](AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1.md) CTR-AH-EDGE-001/002 保留公共来源身份和一跳边界。

## 4. Current State
STATE-MRL-001。两基线按来源的全局及令牌计数均在客户认证前。
## 5. Observations
OBS-MRL-001。2026-12-30，第 3 节主干及 CTR-MAFV3-001 旧版源码，静态核对 src/server.ts 与 src/routes/oauth.ts 的中间件顺序。
## 6. Claims and assumptions
CLM-MRL-001。同源可共享额度，不能据此认定任何一次具体失败的根因。
## 7. Evidence relations
EVD-MRL-001。以上观察支持该判断，未证明现网配对或部署。
## 8. Decisions
DEC-MRL-001。仅隔离经证实的私有直连且成功核准的直接机机请求。即使是同一合法机器客户，经公共路径仍按可信来源 IP 限流。保留原令牌、认证与授权规则、有效配置、时窗、计数生命周期、错误及日志约束。不得授予新权限、添加公共路径或要求客户改端点。

## 9. Contracts
### CTR-MRL-001

仅对精确 `POST /oauth/token` 的 `client_credentials` 适用。独立分桶必须同时满足四项，缺一回到第 002 条原来源限额。

1. 安装前独立核证唯一公网入口强制覆盖为固定公共 Host，清除伪造转发头并注入恰好一跳真实来源，服务仅监听回环且无其他公网途径。受信证据须绑定安装代次、实际监听、边缘配置、唯一私有 Host 及有效期，公私 Host 互斥。证据由受信安装方提供并可撤销，请求不得提供或覆盖。拓扑、监听或配置变更前先失效，换代不得继承。
2. 以运行中真实 socket 核实本地和远端均为回环，本地端点与安装记录一致，原始头中恰有一个逐字匹配私有主机与预期端口的 Host。禁止别名、缺失、重复和异常值。
3. 原始请求无任何转发或代理来源头，含 `Forwarded`、`X-Forwarded-*`、`X-Real-IP`，空值也不接受。缺头本身不证明私有。
4. 严格解析唯一字段及唯一 Basic 凭证。按原协议核实凭证、当前客户及直接 Agent 或 Service 主体、受众、授予及请求范围。只用核验结果中的规范 `client_id`，禁止按声明身份、凭证片段或单一信号选桶。

前三项均成立才允许暂缓来源扣量。先限制本地核验并发及排队、解析开销，再进行昂贵认证，不按未经认证的客户分配计数。四项满足后使用现行全局、令牌两层数值与时窗，分别按客户计数。独立客户互不占额，同一客户换资源或权限不得扩额。私有成功路径不占用共享桶，也不受其耗尽影响。任层超限返回原 429，不得签发、写成功审计或转回公共额度。

### CTR-MRL-002

核验、扣量和签发绑定同一请求和授权结果。签发及成功副作用前复核证据有效性、安装代次和撤销，确保两层并发上限。公域、Host 异常、证据缺失或失效、拓扑漂移、核验拥塞或失败均保留原两层来源限额，不得按自报客户扣量。公共请求仍按原可信一跳 IP 计数。仅在来源不可证时按原降级单一身份计数，绝不采信任意注入的来源头。信任异常降级必须告警。

匿名、格式异常、错密、撤权、越权及签发失败均不得漏计来源限额。超限 429，未超限保留原失败语义。同一层同一桶每请求至多扣一次。计数结果不明拒签。公共用户、浏览器、授权码、刷新、交换、目录及其余路由和健康例外原样。日志禁止凭证、令牌、密钥、敏感头、正文、查询串和可重放派生值。

## 10. Acceptance

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-MRL-001|CTR-MRL-001|同一合法客户分别经公私入口，两客户同源混合并发，交替耗尽两层|固定实进程和一跳边缘，分别令全局和令牌额度先触顶|脱敏安装证据、计数、响应、核验并发峰值与签发数|公共按 IP，私有核准后按客户，超限零签发|共享误伤、按头直放、换键扩额、无界核验|
|ACC-MRL-002|CTR-MRL-002|撤证、过期、核验中换代、额外入口、Host 缺失重复异常、伪转发、错密及越权|一跳与直连混合，含原登录与目录对照|原版差异、两层计数、告警及日志检查|原来源限额生效，失败零新客户桶|漏计、泄密、信任失效后仍享独立额度或其他入口改变|

## 11. Alternatives and disposition
ALT-MRL-001。按请求头识别客户或整体调高限额会让未认证请求获益，排除。
## 12. Migration, compatibility, and rollback

按 [CTR-MAFV3-001](../contracts/minimal-auth-v3/MINIMAL_AUTH_FOUNDATION_V3.md) 同批独审、授权接受、合主后实施。失败整包回退，停发核账，不能以调高限额替代。无生产操作授权。

## 13. Open questions
无待定协议选择。上线条件须另行实证。
