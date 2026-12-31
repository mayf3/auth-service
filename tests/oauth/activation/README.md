# Auth 激活的源码回归

范围为 [CTR-ACT-007](../../../docs/specs/AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1.md) 的源码坐标与 [Lean 模型](../../../docs/audits/activation-model.md) 复核。需要含主线历史的干净工作树、锁定的开发依赖、Python 3.10+、Node 26.7.0 和 Lean 4.19.0。在根目录运行下列命令，把期望 SHA 固定为本次独审的完整提交。

```sh
python3 -IB tests/oauth/activation/verify.py "$EXPECTED_SHA"
python3 -IB tests/oauth/activation/current.py "$EXPECTED_SHA"
```

第一条只在回归通过时退出 0。它重放 16 个定理，拒绝晚到的门、早到的零流量观察、异批计数和时序，比较全部合法前缀和一个失败前缀在两批、11 个序号及两种资格下的 484 个单步结果。它还复核当前工具的退出码、错头及记录出现时的拒绝行为，并确认旧审计不能通过当前头。

第二条返回 3 表示成功观察到了 **HOLD**。返回 2 表示证据不足、活动记录待另审或核验失败。读取明确提交，忽略工作区状态，不接入服务。核对依据为三份已接受规范、MAF V6 逐级承接的原文、冻结包、两份原始读取器及工具。任何相关字节变化须先独立评估。1.19 拒绝对照只修改合成版本并重算载荷摘要。该对照不依赖也不证明未合入的[真实历史草案](../../../docs/audits/20261229-maf/README.md)。

两条命令都没有激活能力。九项资格保持未验证，不接收签收、不生成真实记录、不读取部署或授权。
