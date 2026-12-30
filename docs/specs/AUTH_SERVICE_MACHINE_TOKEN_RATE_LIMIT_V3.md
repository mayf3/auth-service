---
spec_id: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V3
status: superseded
accepted_by: "Codex Root under explicit owner delegation for authenticated machine quotas on this installation only"
accepted_at: "2026-12-30T14:48:16+00:00"
accepted_proposal_head: 98619a18dc5342d888de47fcaf1cc90e338e1f29
accepted_proposal_sha256: cdf2b61cbeaf538e9da7d7fbfa2613c046d90cdbb66a7041fa9ff78d5a9cd458
acceptance_base: 416d4431f6e52ad15d64ee501629b1cf0494af58
independent_review: "Checker R2 ACCEPT. Native client verification, fail-only source reservations and a guarded restart window. No production operation authorized."
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope: [mayf3/auth-service, quota isolation for authenticated direct machine token requests]
governed_by: [MINIMAL_AUTH_FOUNDATION_V5, AUTH_SERVICE_MOBILE_PUBLIC_HOSTING_V1, AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2]
external_authorities: []
supersedes: [AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V2]
superseded_by: AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V4
owners: [mayf3]
---

# 直接机器请求按原生验密结果计数

## 1. Goal
同源客户成功换令牌互不占额，未认证请求不能选择客户桶。
## 2. Scope and non-goals
仅 CTR-MAFV5-001 的单进程固定装配。保留其他发行的既有行为，禁新增许可或通用签发面。
## 3. Authority and dependencies
SUPERSEDE / CONTROLLED。整体取代 416d4431f6e52ad15d64ee501629b1cf0494af58 的[完整 V2](AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V2.md)，含其纳入的 V1。继续服从 CTR-AH-EDGE-001/002。
## 4. Current State
STATE-MRL3-001。可信公共代理和直连可共用同一监听。
## 5. Observations
OBS-MRL3-001。2026-12-30 核对基线直接签发器，验密成功之后仍可能拒绝所请求的范围。
## 6. Claims and assumptions
CLM-MRL3-001。将授权拒绝计入错密会误阻同源正常请求。
## 7. Evidence relations
EVD-MRL3-001。原生验密与签发之间的先后关系支持分别验证这两个条件。
## 8. Decisions
DEC-MRL3-001。来源约束未验密请求。已验密请求按规范客户计数。两者均不改变授权判据。
## 9. Contracts
### CTR-MRL3-001

仅受审装配在监听前显式安装一次，固定原直接签发模式、回环监听与原可信单跳设置。与原入口证明模式互斥。配置、装配或状态不符拒绝启动。禁依赖进程外连续证明。HTTP 输入不得改变安装状态。原用户登录、授权码、刷新、交换、目录、健康检查、公共代理及原限额不变。

覆盖原令牌入口所有实际进入 client_credentials 的请求，含等价路径及编码。已识别机器请求的匿名、格式错误、凭据不唯一均计入下述 5 次失败额度，且保留原两层来源限制和失败语义。未识别为机器请求的解析失败保留原两层，禁止进入验密。直接机器验密前以可信来源 IP 预占失败名额，每来源滚动 900 秒最多 5 次未验密失败，含预占在途。使用原单跳边界，不能信任任意来源头或按自报客户、受众、凭证片段分配。来源不可证按单一降级身份限流并告警。错密、未验密退出保留占额。有效验密立即归还，即使随后授权拒绝。来源已满返回 429，不再验密。等候者取得预占后才准验密。队满、超时不验密，已识别的未验密退出仍受该来源失败上限约束。先限制解析及核验开销，最多 4 个并发核验、4 个排队、等待 750 毫秒，过载拒签并保留原来源限制。无界键、遗留预约、重复结算及过期放行均禁止。

### CTR-MRL3-002

在同次原生核验确认活动客户、主体和密钥一致后，只按核验结果中的规范 client_id 计量，每客户滚动 900 秒最多 300 次已验密请求，跨资源、权限和来源共享。验密后权限拒绝、签发失败也只消耗该客户额度。授权与签发仍须全部原生检查。请求、验密结果、扣量、授权结果和签发一一绑定。计数须在签发与成功副作用前完成。超限 429，未知拒签，均禁止换桶重试。未通过验密不建客户桶。两类超限均禁止缓存。单进程内存计数，禁止并行多实例和自动切回旧模式。仅从原未启用版本首次切入且独占消耗本次安装的唯一首次启动标记，方可从空窗开始。重启丢失计数、首次状态不明时，直接机器签发自启动起拒绝 900 秒，其余入口正常。按单调时钟计窗，墙钟变动不得缩窗。单调时钟异常拒绝直接签发，重新启动仍按丢失计数处理。只记脱敏计数，禁止记录凭据、令牌、请求体、敏感头和可重放派生值。
## 10. Acceptance

|ID|Contracts|Method|Environment|Required evidence|Expected result|Failure condition|
|---|---|---|---|---|---|---|
|ACC-MRL3-001|CTR-MRL3-001|同源混合并发、错密、未知客户、匿名、重复凭据、畸形机器请求、断线、队满、服务启动错配、可信来源对照|固定装配与原服务实进程，单跳及直连|脱敏响应、旧路由对照、并发与失败计数|第六次验密受阻，预约可回收，原登录不变|漏计、超卖、伪造身份选桶、静默回退|
|ACC-MRL3-002|CTR-MRL3-002|同源两客户、换权限及受众、验密后拒绝、等价编码、窗口边界、耗尽后重启、时钟异常和人类登录对照|两类机器主体和原生签发器|响应、核验和签发次数、客户额度|首客第 301 次无签发，次客不受影响，越权无签发，失窗保护满期才可重新签发，原登录不变|共享误伤、额度重置、未授权成功、泄密|

## 11. Alternatives and disposition
ALT-MRL3-001。分监听需要同步切换多个调用方。单监听按已证身份即可隔离额度。
## 12. Migration, compatibility, and rollback
按 CTR-MAFV5-001。切换前独审并保留原配置和制品，空闲切换，失败停发核账、整包回退。禁止使用本稿单独授权生产变更。
## 13. Open questions
无待定语义。
