---
spec_id: AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1
status: accepted
accepted_by: "Codex Root as explicitly delegated auth-service maintainer for activation contracts and source only"
accepted_at: "2026-12-31T06:57:17+00:00"
accepted_proposal_head: 2d5d97068e8a6d4d3e6a900663dec3edada17f67
accepted_proposal_sha256: 4b035616ad14ca20683a1fef4f9a667fbd6aff8696f485d20edad62128bc0c60
acceptance_base: 427f8479f04ba9213dd4ae07ee8876a675476eea
independent_review: "Codex harness_current PASS on the proposal. No activation record, release, grant, migration or switch."
independent_review_sha256: e706a08f07a50d8f75e211a5074e5a846c3883299f92a3c7f5b4f84500dfc240
spec_kind: implementation
authority_level: governing_spec
implementation_authority: contracts
production_apply_authority: none
scope:
  - mayf3/auth-service
  - V1-only release qualification and unique activation evidence
governed_by:
  - MINIMAL_AUTH_FOUNDATION_V6
  - AUTH_SERVICE_DEVELOPMENT_GOVERNANCE_ADOPTION_V2
  - AUTH_WORKFLOW_TRACE_ACCESS_V1
  - AUTH_SERVICE_AGENTCORE_IDENTITY_RESOLUTION_V1
  - AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4
  - AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V4
external_authorities:
  - repository: mayf3/dsh-agent-core
    authority_id: AGENT_CORE_AGENT_CREDENTIAL_PROVISIONING_V1
    revision: d10f56ea51023938b634b12530522c2662fc6d96
    relation: interoperates_with
supersedes: []
superseded_by: null
owners: [mayf3]
---

# Auth V1 单协议发行与激活

## 1. Goal

同一组可核对的发行制品、调用方和部署事实，才能证明一次有效的主线切换。缺项、重复、混批、失效或未知时停止。仅在接受并进入主线后授权下列源码和隔离验证。本文、证明、测试及其合并均不签发业务许可，不接受任何实际激活记录。

## 2. Scope and non-goals

覆盖候选装配、已知客户的只读核对、阶段与证据格式、只读资格检查、记录投影、结构兼容及回退约束。Auth 负责发行、身份和自身的授权边界。其他仓负责自己的调用与业务判定。禁止以此改变旧协议、凭据、用户会话、客户、实际授予、配对方式、限流、数据、生产部署或真实流量。没有轮换、导出原文或修改调用方的授权。

## 3. Authority and dependencies

本案为 NEW、EXEC_PLAN、CONTROLLED，先文档。基线 B 为 mayf3/auth-service 的 427f8479f04ba9213dd4ae07ee8876a675476eea。

- [MAF V6](../contracts/minimal-auth-v6/MINIMAL_AUTH_FOUNDATION_V6.md) 按逐级固定原件继承 V5、V4、V3 和 [V2](../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md)。依 CTR-MAFV2-002/003/004/010/011 细化被指名的子规范。V2 的原接受坐标、冻结 V1 1.3.0 和 V0 生效边界不变。禁止把旧配对例外推广到新发行。
- 保留 [V1 一致性](../contracts/minimal-auth-v1/conformance.md)、[消费者盘点](../contracts/minimal-auth-v1/v0-to-v1-migration.md)、[身份解析](AUTH_SERVICE_AGENTCORE_IDENTITY_RESOLUTION_V1.md)、[工作项](AUTH_SERVICE_WORKFLOW_HUMAN_WORK_ITEM_ISSUANCE_V4.md)、[限额](AUTH_SERVICE_MACHINE_TOKEN_RATE_LIMIT_V4.md) 和 [WTI](AUTH_WORKFLOW_TRACE_ACCESS_V1.md) 原义。当前目标仅冻结合同 1.18.0。其他版本和渠道须重审。未冻结草案不得进入本批。
- Core D.7.3 的 Phase B 仍需该仓独立授权。本案仅定义 Auth 侧的新读取与联验输入，不能凭 Auth 对拍宣告 Core 已实施。各消费者、发行、保管、专属接入、紧急停用和最终披露授权分别验证。

## 4. Current State

STATE-ACT-001 · 2026-12-31 UTC 对 B 的静态核对。主线没有本规范的已接受前身或有效激活记录。存在多种启动方式，独立的发布材料尚缺。依据 OBS-ACT-001..003。此状态不推断生产运行、权限或流量。

## 5. Observations

各项均为同一 B 的 Git 对象观察，可用 git show 与 ls-tree 重放。

- OBS-ACT-001 · src/config/env.ts 和 src/routes/oauth.ts 含模式选择，src/routes/idempotent.ts 有创建和 external-ref 读取，未见已知客户按 ID 的正式读取挂载。
- OBS-ACT-002 · contract-bundles/minimal-auth-v1 的 manifest 固定 1.18.0，消费者矩阵保留历史八项。V2 指定目录中没有记录。docs/audits/20261229-maf 的原核验器限定了历史输入。
- OBS-ACT-003 · tests/oauth/migration-v1-static.test.ts 第 45 行约束单文件 500 行，prisma/schema.prisma 共 735 行。旧快照中的单文件路径已被多个消费者直接使用。

## 6. Claims and assumptions

CLM-ACT-001 · SUPPORTED。选用某个模式或重放历史审计都不足以证明单协议制品及新批次。CLM-ACT-002 · OPEN_ASSUMPTION。独立来源能给出完整、及时且可归属的真实成员与流量。该前提必须逐批举证，单一清单或形式化模型不能自行建立它。

## 7. Evidence relations

EVD-ACT-001 · OBS-ACT-001、002 SUPPORTS CLM-ACT-001，OBS-ACT-003 SUPPORTS STATE-ACT-001 的源码结构差距。坐标为 §4 的 B 与 §5 文件，只证明静态缺口。没有来自已部署环境的 CLM-ACT-002 证据，缺失时按 CTR-ACT-002 和 004 中止。

## 8. Decisions

- DEC-ACT-001 · 仓主沿用唯一、不可跳步的批次和独立授权。程序投入运行、全局生效、授予访问分别裁决，避免把未获授权的业务访问当作生效前提。
- DEC-ACT-002 · 候选须由封闭 V1 依赖及独立资格事实组成。保留已审的原制品作为切前来源，禁止以环境变量、同版本字符串或历史审计结果替代制品同一性。

## 9. Contracts

### CTR-ACT-001 · 批次和事实

定义批次 b 为规范版本向量、部署域、不可复用批次号、原制品、候选代码和制品、预期配置、调用方与入口计划清册、信任根版本、数据库目标版本、观察窗口计划及独立批准计划的规范摘要。只固定事前输入，不含后续操作、审批结果或实测值。实际装载、激活、流量和批准回执是绑定 b 的下游证据。固定实现 Git SHA、完整构建依赖、冻结合同源码及运行摘要，记录各阶段各自环境。隔离和生产环境按清册分别绑定，禁止混用。时间与授权代从受信来源核实。更换任一输入使依赖它的资格失效，重新取证并核对已执行效果，不重做已提交动作。

每项事实绑定 b、种类、对象、环境、起止时刻、原始收据引用及摘要、可核实来源、当前有效性和独立复核。证明者不得以自报身份、文件名、同一版本号或待验程序生成的期望值自证。仅独立认证、仍有效、语义一致的 PASS 可用。显式失败与不可得分别记 FAIL、UNKNOWN。相同事务重放先核原键与全量请求摘要，不增加票数。冲突、超时、结果未知均冻结依赖，查询原操作直到唯一确认，禁止换号补发。不可输出授权值、对象私文、凭据或身份明细。

### CTR-ACT-002 · 调用关系封闭

以服务和运营方固定的发行、委派、入口及调度目录为独立期望集合，反向核对实际进程、代理、脚本、入口、路由、签发和资源校验计数。按调用方制品、实例、来源、方法、路由模板、授权流程、目标受众、协议、主体类型逐项标识。共享 URL 分开处理，双向差集须空，原始重复、未知成员、空分母均拒绝。每项包含 V1 迁移 §6 所有字段、固定远端 SHA、部署源、对应审核人、开关和可回退或已退役证据。历史范围外、低频、离线缓存和管理工具均要核清。授权表与受众列表都不能单独充当成员清册。

每个依赖只能属于 PRE_CUT_EXISTING_SURFACE 或 CUT_INTRODUCED_SURFACE。前者须在已部署原包的现有 V1 入口完成真实迁移和核对。后者须在切前固定版本并通过同一候选的隔离真实进程联验。已知客户 ID 查询、WTI 均属后者，须列入切换清册。无正式程序、配置或启用证明均不得裁剪成空集合。生产阶段逐个核实所有切换专属调用方。既有配对、专属工作项、旧版独有路由、历史独立 Inquiry 窗口须先证实持续可用，或有原权威认可的完整退出证据。不得为合格而恢复已退出路由。

### CTR-ACT-003 · 单协议候选

在全新隔离目录构建 V1-only 发行，不改变现有安装。固定真实入口、路由、编译后依赖闭包、构建脚本、生成物、运行依赖和启动配置。逐文件允许清单与实际装载相符，绑定最终字节。禁止打包旧协议、模式开关、无鉴权旁路、逐请求降级、测试签发器和临时数据。必须仅接受精确冻结载荷、受信发行者、约定算法与受众、既定用途、期限和每条路径的独立授权。不得自动补建主体、注册、授予或迁移。运行时缺依赖、密钥保管、合法接入或关闭能力时拒绝就绪。禁止以替换整个旧仓或强制设置模式实现切换。

允许按严格子集构建隔离工程样本，标明缺失项并拒绝把它计作第一步完成。完整候选必须覆盖所有在役消费者、专用入口及真实依赖，复验一致性 §14–15、旧约拒绝、未迁移领域和跨仓验收。缺少正式 WTI 安装时只能保持关闭并拒绝该批次。WTI 专用协议、物理绑定、权限隔离、终止、审计、撤销和回退沿用 CTR-AWTA-001..009。不得将测试进程改名部署，生产开通另需发行、接入、操作与具名许可依据。

### CTR-ACT-004 · 完整观察窗口

先冻结统一时钟、各来源边界、覆盖周期、缓存寿命、切点和持续时长。窗口必须覆盖全部既有来源、失败和拒绝、重试、定时及低频实际调用。每个在役来源都须有正向归属证据、连续计数和双端总量对账。核对窗口前后累计值及其间单调性，拒绝采集间隙、计数重置、版本漂移、缺样本和跨窗口拼接。按入口独立计算旧请求与旧校验分支的非负增量，二者均须处处为零。有漏采或变化先解决原因再完整重测。禁止从无服务或只见新请求推断零旧流量。

### CTR-ACT-005 · 有序执行

只接受同批、依次完成的前缀。上一阶段收据须先于下一阶段使用，因果顺序不可比较时拒绝。切前先独立核查可得的全部门。切后才可取得的事实不得提前宣告。每次真实操作另需有效、限定目标、时段、次数、角色、回退和保管的执行授权，真实迁移与切换分别确认。

| 顺序 | 完成所需的独立证据 |
|---|---|
| 1 | 完整单协议候选、同版源码与制品审核、原件来源及回退资格 |
| 2 | 同一候选的隔离真实服务、版本化数据库、JWKS、OKR Human、Workflow Direct/OBO、ADC 源与代理、领域拒绝及专属通道 |
| 3 | 固定 SHA 的 Core State F 真实调用和其余 CUT 调用方的隔离端到端回执 |
| 4 | 已有生产面全部消费者在切前原制品完成迁移，核对授权、缓存、撤权和业务结果 |
| 5 | CTR-ACT-004 通过，门 1 至 8 均有同批合格证明，关键条件在切换点重验 |
| 6 | 获准部署完整 Auth 发行并核对实际装载摘要，禁止双版本择路 |
| 7 | 逐一核对切换专属端点生产就绪、拒绝、隔离与停发行为 |
| 8 | 全部切换专属调用方按固定版本实际启动并由对端与运行监督独立核验 |
| 9 | 同一主线重验、九门全部通过，步骤收据到此截止，随后才独审与接受唯一记录 |

第 8 步要求实际运行程序、端点与配置一致、可用性和正确拒绝证据。WTI 使用已批准的无业务权限运行状态，核验正式调用方、独立控制面就绪、禁用交付与零披露，不签发真实 Trace 票、不调用真实来源、不引入临时许可。工作进程未运行、缺少正式依赖、仅源码或合成替身均失败。若未经批准无法完成这种程序启动，保持停步。第 9 步之后的真实许可仍受 AWTA §12 全部条件约束。不得以程序启动替代许可，不能因无业务许可省略第 8 步。

### CTR-ACT-006 · 九门与唯一记录

门序和含义取 CTR-MAFV2-003，完整加入本批，严禁改名、漏项、重复、未知扩展、按数量投票或跨批补项。门 4 只计真实 PRE_CUT 迁移与固定 CUT 调用方隔离验证，门 5、6 切前用符合约定的真实隔离进程，门 8 必须覆盖发行方及全部消费者真实远端完整提交与部署目标。门 9 仅在第 8 步之后对同批正式入口完成主线复验。每门需独立复核，受审改动作者不能兼任独审。

唯一候选路径为 `docs/contracts/minimal-auth-v2/activation/MINIMAL_AUTH_FOUNDATION_V2_ACTIVATION_V1.json`。本文不创建该文件。仅可由经另行授权的发行责任人于第 9 步生成候选。记录是不可变的 UTF-8 JSON 对象。精确字段如下。无空值、未知字段、重复键、非规范编码或隐式转换。所有引用均为受控、内容寻址的脱敏原件，不嵌入个人数据。

| 字段 | 校验规则 |
|---|---|
| id、schema、status | 精确字符串 MINIMAL_AUTH_FOUNDATION_V2_ACTIVATION_V1、AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1、accepted |
| batch、environment、authority、implementation、artifact、callers、window | batch 为 §001 批次 SHA-256，其他各为该批相应独立清册的 SHA-256。authority 含接受的 V2 修订、现行逐层原件与本子规范。implementation 和 callers 包含全部 40 位 Git SHA、构建来源和计划激活绑定，实际动作由 steps 和 executions 核实 |
| steps、gates | 各为长度 9 的有序数组。元素恰有 name、evidence、result。前者 name 为十进制字符串 1 至 9，后者为九门精确名。evidence 为独立证据包 SHA-256，包含 §001 的全部坐标、时间与签收，result 只能为 PASS |
| review、acceptance、executions | 三份独立凭证 SHA-256，分别包含独审、仓主接受和所有执行身份、经认证权限及 UTC 时刻，复核顺序及有效期。executions 仅签认批次及已完成的动作与收据，不含后续核心、独审或接受摘要，禁止自我背书 |

SHA-256 为小写 64 位十六进制，Git SHA 为小写 40 位。对象键按 ASCII 升序，数组保序，字符串限上述可见 ASCII 枚举与摘要，无额外空白、转义、BOM 或尾换行。步骤和门的签收只针对各自事实及前驱，不包含后续核心或其签收。先固定执行凭证，核心为去掉 review 与 acceptance 的规范对象，先独审再由仓主接受核心和独审摘要。最终主线记录字节还须有外部精确提交的独立复核和仓主接受证据，不能把自引用摘要写入本身。完整性与授权分别核。按独立发行清册核唯一性，草案、同 ID 多记录、其他路径替代、旧任期、被撤销或原件不可得均无效。

六项投影仅在唯一有效记录及当前实际批次一致时成立。依次为 MINIMAL_AUTH_FOUNDATION_V2_MAINLINE_EFFECTIVE、AUTH_TOKEN_CONTRACT_V1_PRODUCTION_EFFECTIVE、production_deployment.status、consumer_migration.status、legacy_consumers_migrated、v0_compatibility.supersedes_v0。失败向量为 false、false、not_ready、not_started、false、false。成功向量为 true、true、ready、completed、true、true。禁止改写历史 V1 字段和冻结 manifest。只读离线工具没有签署、接受或授予能力。

### CTR-ACT-007 · 结构和历史可复核性

Auth 必须保留持久数据语义与历史证据的原始判据。允许仅以无损声明分组将 Prisma 源拆成有唯一清册的多文件模式。每片及原有限制对象仍逐文件不超过 500 物理行，唯一生成器与数据源，逐声明全文守恒，跨片引用、逻辑模型、迁移顺序、客户端接口、查询与 DDL 必须等价。固定工具链和输入集合，默认入口、显式构建、镜像、资格检查、隔离拷贝和来源摘要全部对齐；缺片、重片、额外片或过期单文件调用拒绝。历史 SQL 身份与签收依据不变，不建立数据迁移。分阶段夹具不得扩大选取的迁移集合。固定的历史装配仍用原始字节与原准入，禁止把新结构倒灌为旧制品。

保留历史审计的固定输入、真实版本对照、拒绝范围和退出码。真实历史重放必须用对应对象，缺失为证据不足。当前审计独立绑定受审头、父权威逐层原件、候选和冻结包的完整摘要、门清单、运行读取器与记录状态。不得将旧头自检改为无条件成功。输入变化重审。普通源码回归应对历史与当前分别给出判据，不要求无关的未合并对象存在。合成拒绝对照单列。原工具缺证、资格不成立与验证工具自身失败分别记录，禁止将验证进程的成功退出码解释为切换许可。

### CTR-ACT-008 · 故障、审计和恢复

每次阶段转移保留原始收据、只增的因果顺序和独立批准，绑定前驱、操作键、请求摘要和前后版本。证据库须单写者、持久原子提交、重启后按原键对账。无法原子跨服务时先落义务，再获外部回执并精确收敛，未结期间禁止推进。时钟、签发、撤销、证据或权威漂移均使下游资格立即失效。任何主动写均先重验授权及对端代次。保留原停发、到期、删除、留存、受限审计和紧急停用规则。

先阻止新增动作及披露，按原约独立撤权、隔离风险、核对未决交付；只允许经过独立演练和另行批准的整包回退。拒绝重新开放旧授权、重放未决委托、使用旧票据复活权限或恢复已终止的配对例外。无法证明恢复安全时继续保持关闭。证据失效时原件保留为历史，不修补签收、不自动重试，重新核准前不得投影为有效。

## 10. Acceptance

全部为待执行的拒收条件。E1 为合成离线，E2 为独立真实进程与隔离库，E3 为另行批准的真实发行。E3 仅取已经批准的真实顺序和合法路径收据。缺项、乱序、额外流量及其他负控仅在 E1 离线副本或 E2 隔离环境注入。每行均须具备本节所列环境的完整收据，不能按子项推定全行通过。

| ID | Contracts | Method | Environment | Required evidence | Expected result | Failure condition |
|---|---|---|---|---|---|---|
| ACC-ACT-001 | CTR-ACT-001 | 更换批次、来源及授权代，重放同键与异值请求 | E1/E2/E3 | 身份、版本向量、前后收据 | 仅原批合格，重放无新增 | 跨批、不可核来源或异值被接受 |
| ACC-ACT-002 | CTR-ACT-002 | 双向清点，在共享路由删一授权流程、重复或替换调用方 | E1/E2/E3 | 独立目录、部署、流量、退役凭证 | 逐入口一一对应 | 空集、漏项或代理折叠被接受 |
| ACC-ACT-003 | CTR-ACT-003 | 核装载闭包和完整路由，对照旧协议、错摘要与子集包 | E1/E2/E3 | 制品、原生启动和业务回归 | 只有固定完整单协议发行合格 | 双协议、夹具或子集进入切换 |
| ACC-ACT-004 | CTR-ACT-004 | 插入漏采、单次旧请求、短窗口、重置及稀疏来源 | E1/E2/E3 | 窗口及逐源双端原始增量 | 完整且处处为零才通过 | 用空样本、抵消或拼接证明零 |
| ACC-ACT-005 | CTR-ACT-005 | 逐步缺失、交换次序、部署前启动调用方、仅源码、提前授予 | E1/E2/E3 | 九步前驱链、隔离与线上独立回执 | 仅依序完成，调用方启动不产生访问许可 | 省略 State F、未启动、预支许可 |
| ACC-ACT-006 | CTR-ACT-006 | 删换每一门、双记录、错路径、重复 JSON 键、自审、撤回 | E1/E2/E3 | 规范字节、完整九门、复核与接受原证 | 仅唯一有效记录投影六项 | 任一反例投影成功或改写历史 |
| ACC-ACT-007 | CTR-ACT-007 | 验证模型、DDL、逐片上限与失片，分别重放历史及当前版本 | E1/E2 | 双版本字节、客户端及加载回执、负控 | 无结构差异，历史边界保留 | 丢声明、放宽旧断言或借证 |
| ACC-ACT-008 | CTR-ACT-008 | 中断、回放、撤权、未决写与整包恢复演练 | E1/E2/E3 | 切点、不可变台账、独立关停与恢复核验 | 先关闭，至多一次收敛，业务权限无扩大 | 新键重试、局部回退或旧权复活 |

## 11. Alternatives and disposition

ALT-ACT-001 · 拒绝以模式变量、合并状态或历史工具的成功返回证明真实切换。ALT-ACT-002 · 拒绝要求第九门在切换前通过，也拒绝以真实 Trace 授予作为第八步前提。二者都会破坏既定时序。

## 12. Migration, compatibility, and rollback

先按第 9 节执行。候选资格另依同批 [V1 运行契约](AUTH_SERVICE_V1_CUT_RUNTIME_V1.md) 和 [专用接入契约](AUTH_SERVICE_WORKFLOW_TRACE_INGRESS_V1.md) 的主线接受状态。与切前原制品保持分离。保留既有撤权路径，不得借回退恢复配对例外或绕过持久授权。完整批次或任一必需依赖缺失时，只允许隔离开发及证据准备。任何真实迁移、切换、签署记录和业务开通分别另批。

## 13. Open questions

没有待选的协议默认值。实际调用方、授予、材料保管人、部署与窗口等均为环境事实，未核实时停在相应前置条件。第八步的无业务资格运行须由该批正式程序独立验证，缺失不可替代。参阅[数学模型与证明](../audits/activation-model.md)了解其适用范围。
