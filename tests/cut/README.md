# V1 专用入口隔离核验

本目录只核对 [CTR-CUT-003](../../docs/specs/AUTH_SERVICE_V1_CUT_RUNTIME_V1.md) 允许的工程子集。普通 OAuth、既有配对、Inquiry、正式限额和控制面接入、Trace 业务签发均未装入。不能部署，不计入激活步骤。没有默认监听、生产配置、安装脚本或授权。测试调用真实程序加载入口，配置限临时身份、受控回环、独立测试证书和合成事实。

## 构建与核对

仅在洁净检出、空的隔离目录、锁文件安装依赖及 Node 26.7.0 上运行。令 EXPECTED_SHA 为已核的完整提交，PRIVATE_DIR 为已创建的私有临时目录，artifact 目标尚不存在。当前构建从该提交按 Git 对象取件。输入声明、工具版本、冻结快照、产物清单和实际装载图分别核对。生成器重新计算 1.18.0 冻结包摘要。评审须逐项审查编译前后清单及实际依赖，清单没有自动更新口。

```sh
python3 -IB tests/cut/verify-subset.py "$EXPECTED_SHA" "$PRIVATE_DIR/artifact"
python3 -IB scripts/build-auth-v1-subset.py --head "$EXPECTED_SHA" --verify "$PRIVATE_DIR/artifact"
```

核验程序两次生成独立目录，按路径、类型、执行位、长度与摘要检查。逐文件删改，另试旧头、增件、链接和快照替换，拒绝不受审载荷。它不运行被改写的可执行文件。实际加载探针覆盖本次测试路径，全量发行仍须独立核安装来源、操作系统、工具完整性、动态装载、监督者和所有依赖。

## 运行边界

CI 的 Direct grant regression 在同一绝对 CANDIDATE_ROOT 下串行运行两组测试。专用 State F 按已知客户 ID 核对当前保存的关系。单元夹具只给出合成事实，独立的 state-f.pg.ts 用 GitHub 临时运行器的 PG16 实例核对真实查询。只读关系不说明调用方已安装、凭据有效或真实业务可推进。专用 Trace 只允许批准的闭态探测与受保护公钥读取，不提供开通操作。测试前后核对相同制品。所有调用方、真实业务授权、全局信任、持续撤权和四仓联验仍需独立证据。
