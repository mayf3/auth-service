# MAF V2 九门与工作流执行入口的离线复核

2026-12-29 冻结一次对照。结论为 **保留 1.18.0 主干，暂缓合入 1.19.0 草案，不激活**。主干能生成正式运行快照。草案的合同包校验也通过，但正式生成器拒绝未冻结的快照。单独生成测试候选后，两个真实加载器均拒绝 1.19.0。本次没有发票、发放任何权限、连接生产、远端提交或开放服务。

| 对照 | 固定提交 | 观察 |
|---|---|---|
| Auth 主干 | `83de258c0033448440701022f9279c098809cf4f` | 1.18.0 已冻结。两种读者均接受。原生验证器列出 0 个冻结阻塞、1 个生产阻塞、2 个消费者迁移阻塞 |
| 本地 feat/s2s-workflow-execution-ingress-v1 | `968ab7576893d1505f4df83e755386a780ebabc9` | 1.19.0 草案。两种读者均报版本不支持。阻塞分别为 1、1、2 |
| V2 合同引用的历史包 | `36a11136745bae7a371d21ba62d9617942c41afa` | 复核 1.3.0 的树与清单摘要，不用历史生产字段判断当前状态 |

两个分支来自共同祖先 `dc25846d9093e848b664707a1a21109fa96759f9`，草案独有 1 笔提交，主干独有 5 笔。复核时远端没有同名分支，GitHub 按分支名检索全部状态的 PR 也未命中。脚本用精确提交取证，后续若缺该本地对象会明确退出，不能把缺失解释为已合并或不存在相关工作。

## 九门的证据缺口

[MAF V2](../../contracts/minimal-auth-v2/MINIMAL_AUTH_FOUNDATION_V2.md) 的 CTR-MAFV2-003、010、011 规定九门和独立激活记录。静态比对 [V1 第 9 节](../../contracts/minimal-auth-v1/v0-to-v1-migration.md) 的九个原名和次序全部相符。主干和草案均无指定记录，没有可投影为生效的整组证据。缺证保留未核实。历史明细只说明各自审过的对象。

| 门 | 能复核的事实 | 待提供的材料 |
|---|---|---|
| NARROW_CONTRACT_REVIEW_PASS | [窄审报告](../AUTH_TOKEN_CONTRACT_V1_NARROW_REVIEW_REPORT.md)仅核历史设计。1.18 Trace 有独立源码冻结记录，1.19 入口复核项仍 open | 最终拟切换组合的受理范围、精确版本及独立审查回执 |
| CONTRACT_BUNDLE_FROZEN | 历史 1.3.0 清单摘要匹配。当前 1.18 已冻结，1.19 仍是 draft | 绑定实际切换制品与冻结清单。如选新入口，须先另行受理并审后冻结 |
| ALL_CONSUMERS_INVENTORIED | [矩阵](../../../contract-bundles/minimal-auth-v1/metadata/consumer-verification-matrix.json)标注 2026-07-18。列有 5 个首批成员和 3 个范围外旧消费者 | 补最新全量清单，区分切换前可用接口与切换后才有的接口，逐项绑定远端版本、责任人和迁移证据 |
| ALL_REQUIRED_MIGRATIONS_COMPLETE | 矩阵中仅 svc-forum 标 completed，其余 4 个首批成员标 not_started。该表不能证明今日部署状态 | 切换前的既有接口消费者完成正式迁移。仅切换后可用的调用方先固定版本，完成隔离真实进程联验 |
| REAL_PROCESS_CONFORMANCE_PASS | 本次覆盖合同验证程序与读者，不包含完整服务矩阵 | [V1 一致性第 14、15 节](../../contracts/minimal-auth-v1/conformance.md)的 Auth、数据库迁移、JWKS、OKR、Workflow、ADC、入口和真实进程的版本及请求回执 |
| DOMAIN_AUTHORIZATION_NEGATIVE_PASS | 范围字符串和注册表负例不能核实业务授权 | 同上第 11 节。有效凭据下核无可见权、非当前受派人、状态拒绝、委托不继承代理管理员四类领域拒绝 |
| LEGACY_TRAFFIC_ZERO_GATE_PASS | 离线无流量数据，空数据不能当零 | 固定窗口、来源完整性、每个旧入口与消费者的零流量证据及监测中断处置 |
| REMOTE_EXACT_SHA_AUDIT_PASS | 回读主干与分支仅说明 Git 状态 | 最终发行方、所有目标消费者、切换制品及调用方完整远端提交和独立审计结果 |
| MAINLINE_RECONFORMANCE_PASS | 未执行切换或生产验证 | 获准切换后逐项核验端点、调用方启用和主线复验，最后才由有权方审核并接受唯一激活记录 |

[原生冻结元数据](../../../contract-bundles/minimal-auth-v1/metadata/freeze-gates.json)中精确 JWKS URL 为 open。远端消费者 SHA 和 llm-todo 授权矩阵为 deferred，分别须由部署、消费者及其业务负责人确认。它们属于合同包自己的分类，不能与上述九门相加。历史记录没有证明现行站点是否可用。本轮未请求站点，也未读取线上配置。

## S2S 和 WTI/1 的处理

旧分支仅动合同包 12 个文件，原有 18 行完整保留。新增 `agent-core-workflow-execution-ingress-v1` 仅供 SERVICE 直接调用，声明 `workflow.execution.kick`、`workflow.wake.deliver`。人类、Agent、委托不在其授权对象内。两个声明不代替 `svc-workflow` 的 `workflow.execute`，亦未授予 Trace。两个版本的静态夹具均报 27 个正例与 146 个反例，草案另有执行入口专用运行时生成的夹具，不以静态数量代表覆盖。

[现行 Trace 合同](../../specs/AUTH_WORKFLOW_TRACE_ACCESS_V1.md)将 Trace 列为切换后才可用的接口，生产开通另受九门约束。1.19 没有配套的受理 Spec、[发行端快照校验](../../../src/lib/oauth/v1/contract.ts)、[测试读者](../../../tests/helpers/load-candidate-snapshot.ts)或[迁移版本校验](../../../src/lib/oauth/v1/trace-migration.ts)修改。已有 Trace 迁移按 1.18 精确固定。草案通过结构校验仅能证明候选合同本身。

- **建议先保留现状**。1.18 是源码参照，1.19 保留为历史候选。S2S 与 WTI/1 的生产接线均保持原授权边界。现有 V0 冻结合同继续管辖，运行状态另核。
- **如选择正式推进**，先受理专门的接入契约和对应 Trace 变更，覆盖隔离签发、撤权、旧版本拒绝、审计以及 Core 和 Svc 各自受理的对端。不得放宽摘要、共享授权或允许按请求降级。再按 CTR-MAFV2-011 的顺序，先在隔离环境跑只含 V1 的候选及固定调用方，迁移既有接口消费者，证明旧流量归零。生产切换须另获权限，依次确认端点、调用方及主线复验。只有由专门权威拥有、附独立核验和 Owner 接受的唯一激活记录能证明九门齐备。
- **回退**。本次只增加调查材料，撤回该笔提交即可，原分支及生产均不动。未来真正切换仅允许整套已审发行回退，禁止按请求降级或保留新双协议制品。若撤权、旧票或外部效果有未决项，保持相关入口关闭并核对原回执。

## 离线复跑

在本仓私有隔离工作树根执行。需要本地完整的上述三个 Git 提交、与锁文件匹配的已安装开发依赖、Git、tar、Python 3.10+ 与支持 `--import tsx` 的 Node。无需数据库、凭据或网络。只把固定包与加载器解出至本工作树内的一次性临时目录，退出后清理。只读取固定 Git 对象，不评估未提交文件。若 HEAD 相对主干出现调查目录外变更，先重新核定坐标。

```sh
python3 -IB docs/audits/20261229-maf/test_observe.py
python3 -IB docs/audits/20261229-maf/observe.py
```

第二条命令预期返回 **3**，表示复现已知阻塞。返回 **2** 表示取证不足或观察已改变。脚本无任何批准或转正路径。若检测到激活记录或同名副本，会停止并要求独立核验，不解释自报状态，不另造激活 Schema。它只用于这两份固定资料的一次性对照。不要接入生产门禁或作为通用激活验证器。
