---
spec_id: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V1
status: proposed
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, quota isolation for authenticated direct machine token requests]
governed_by: [MINIMAL_AUTH_FOUNDATION_V3, AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: []
superseded_by: null
owners: [mayf3]
---

# 直接机机签发限额

## 1. Goal
隔离已获准直接机机客户的既有签发额度。
## 2. Scope and non-goals
只改变计数归属，保留公共限流、客户协议和原权限。
## 3. Authority and dependencies

按 NEW / CONTROLLED。基线 `f88c684861491b0baff2811dfb7ca68628501583`，旧制品见 CTR-MAFV3-001。按[公共入口](AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1.md) CTR-AH-EDGE-002 保留公共来源身份和一跳边界。

## 4. Current State
STATE-MRL-001。两基线按来源的全局及令牌计数均在客户认证前。
## 5. Observations
OBS-MRL-001。2026-12-30，第 3 节主干及 CTR-MAFV3-001 旧版源码，静态核对 src/server.ts 与 src/routes/oauth.ts 的中间件顺序。
## 6. Claims and assumptions
CLM-MRL-001。同源可共享额度，不能据此认定任何一次具体失败的根因。
## 7. Evidence relations
EVD-MRL-001。以上观察支持该判断，未证明现网配对或部署。
## 8. Decisions
DEC-MRL-001。只隔离现有直接机机客户的成功授权路径。保留原令牌、认证与授权规则、有效配置、时窗、计数生命周期、错误及日志约束。不得授予新权限、添加公共路径或要求客户改端点。

## 9. Contracts
### CTR-MRL-001

仅精确 `POST /oauth/token` 的 `client_credentials` 候选可延后选择两层限流键。须严格解析唯一字段与唯一 Basic 凭证，通过原有凭证、当前客户及直接 Agent 或 Service 主体、目标、授予和请求范围的全部核验。使用服务端核实的规范 `client_id` 独立计数，按全局、令牌两层分别使用现行数值与时窗。两个客户不得共桶，同一客户换来源、大小写别名、资源或权限不另开桶。不得接受原本非法的拼写。已核实客户不先扣共享桶，也不受其耗尽影响。任层超限先返回原 429，不得签发、写成功审计或转回公共额度。

### CTR-MRL-002

在生成令牌及任何成功副作用之前确定归属、完成扣量并保证并发上限。核验与签发使用同一受信请求与授权结果，撤销或换代必须重验。不得根据声明身份、转发头有无、回环地址、凭证片段或未验真的令牌选桶。核验前仅做有界解析和受限并发的原生认证，不按未认证客户分配持久计数。不得引入无限队列或无界昂贵核验。

匿名、格式异常、无效凭证、撤权、越权、核验或签发失败均按原标准来源路径计入适用两层，超限 429，未超限保留原失败语义。不得按攻击者自报客户扣量或通过错误退出漏计。同一层同一桶每请求至多扣一次。计数或归属结果不明拒签，不得转桶放行。保留严格一跳、边缘去伪造头、缺头降级及告警。公共用户、浏览器、授权码、刷新、交换、目录读取及其余路由和健康例外原样。日志禁止原始凭证、令牌、密钥、敏感头、正文、查询串与可重放派生值。

## 10. Acceptance

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-MRL-001|CTR-MRL-001|先耗尽来源，两客户同源并发、换来源、逐层耗尽|固定实进程，全局和令牌限额分别设为先触顶|脱敏计数、响应与签发次数|各按独立额度，超限零签发|误伤、共桶、换键增额或先签后限|
|ACC-MRL-002|CTR-MRL-002|伪造身份、重复字段、无头、错密、撤销、越权、登录与目录对照|一跳与直连，沿用受测配置|原版差异、两层配额及日志检查|失败限额不变，未认证零客户桶|绕限、泄密、跳过认证或改变既有其他入口|

## 11. Alternatives and disposition
ALT-MRL-001。按请求头识别客户或整体调高限额会让未认证请求获益，排除。
## 12. Migration, compatibility, and rollback

按 [CTR-MAFV3-001](../contracts/minimal-auth-v3/MINIMAL_AUTH_FOUNDATION_V3.md) 同批独审、授权接受、合主后实施。失败整包回退，停发核账，不能以调高限额替代。无生产操作授权。

## 13. Open questions
无待定协议选择。上线条件须另行实证。
