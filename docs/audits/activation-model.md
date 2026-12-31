# 激活的有限前缀与完整观察

这是 [AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1](../specs/AUTH_SERVICE_V1_PRODUCTION_ACTIVATION_V1.md) 的论证材料。它不授予操作权限。文档中唯一的 Lean 代码块按原字节取出，用 Lean 4.19.0 检查。仅依赖 Std。

令 b 表示在核验范围内单射编号的批次。将实际阶段与门分别映射为带批次、序号和独立资格的序列。只有经过身份、来源、时效、停止条件和作用域核验的 PASS 才映射为 true，其余均为 false。按编号投影时须先核对重复、缺项及语义冲突，不得用排序修复实际发生次序。每个门的时间取该门在该批次资格成立的独立收据时刻，门序为规范枚举顺序。阶段次序则来自真实前驱关系。不同流的因果顺序按共同时间下界和上界独立核验，无法确定的顺序不得映射为有序。

- CTR-ACT-001、005、006。证明折叠后游标为 n 当且仅当输入**恰好**是同批的前 n 个合格事实，拒绝状态无法靠后续追加恢复。两个流分别满足此前缀条件还不够。跨流须有迁移后核第七门、前八门最晚于第五步结束时取得、启动调用方早于第九门、复验后才接受的时间证据。形式化序号从 1 开始，时刻函数下标从 0 开始。
- CTR-ACT-002、004。独立清册须非空、去重。同一观察窗口的每个来源均有正样本且无间隙，观测键为清册的排列。计数在验证未重置和连续性后才取自然数增量。证明总量为零推出每个预期来源都出现且两类增量各自为零。检查器不能推导外部清册是否漏记部署。
- CTR-ACT-006、008。证明跨批不能继续使用同一记录，多记录被拒，存在达到有效状态仍无披露权的构造，撤权后禁止披露。新批次代表旧证据失效，并不触发任何真实重试。

这些定理量化任意长度的观察序列。它们不证明程序等价、制品、时钟、签名、业务事实、最终进度或真实权限。资格位、阶段与门的归一化、凭证真实性以及完整分母是外部证明义务，必须另用程序对拍、受控故障实验和独审。构造样本不是部署记录。

```lean
import Std

namespace Activation

-- Natural numbers represent opaque identities injectively on a reviewed batch.
structure Fact where
  batch : Nat
  slot : Nat
  good : Bool
  deriving DecidableEq, Repr

-- Only consume an exact prefix of the prescribed sequence. Failure is absorbing.
def tick (b : Nat) (cursor : Option Nat) (f : Fact) : Option Nat :=
  match cursor with
  | none => none
  | some n => if n < 9 ∧ f = ⟨b, n+1, true⟩ then some (n+1) else none

def replay (b : Nat) (xs : List Fact) := xs.foldl (tick b) (some 0)

def path (b n : Nat) : List Fact :=
  (List.range n).map (fun i => ⟨b, i+1, true⟩)

theorem nextPath (b n : Nat) :
    path b (n+1) = path b n ++ [⟨b,n+1,true⟩] := by
  simp [path, List.range_succ]

private theorem backInduction {motive : List Fact → Prop}
    (l : List Fact) (nil : motive [])
    (append_singleton : ∀ xs a, motive xs → motive (xs ++ [a])) : motive l := by
  suffices h : ∀ ys : List Fact, motive ys.reverse from by simpa using h l.reverse
  intro ys
  induction ys with
  | nil => exact nil
  | cons a xs ih => simpa using append_singleton xs.reverse a ih

theorem prefixLaw (b : Nat) (xs : List Fact) (n : Nat) :
    replay b xs = some n ↔ n ≤ 9 ∧ xs = path b n := by
  induction xs using backInduction generalizing n with
  | nil =>
    cases n with
    | zero => simp [replay, path]
    | succ n => simp [replay, nextPath]
  | append_singleton xs f ih =>
    constructor
    · simp only [replay, List.foldl_append, List.foldl_cons, List.foldl_nil]
      change tick b (replay b xs) f = some n → _
      cases e : replay b xs with
      | none => simp [tick]
      | some k =>
        obtain ⟨_, eq⟩ := (ih k).mp e
        simp only [tick]
        split
        · rename_i ok
          intro h
          have hn := Option.some.inj h
          rw [← hn, nextPath, eq, ok.2]
          exact ⟨ok.1, rfl⟩
        · simp
    · rintro ⟨bound, eq⟩
      cases n with
      | zero => simp [path] at eq
      | succ k =>
        rw [nextPath] at eq
        have h : xs = path b k ∧ f = ⟨b,k+1,true⟩ := by
          have h := congrArg List.reverse eq
          simpa [and_comm] using h
        have e := (ih k).mpr ⟨by omega, h.1⟩
        simp only [replay, List.foldl_append, List.foldl_cons, List.foldl_nil]
        change tick b (replay b xs) f = _
        rw [e, h.2]
        simp [tick, show k < 9 by omega]

theorem noRepairByAppending (b : Nat) (xs ys : List Fact) (bad : replay b xs = none) :
    replay b (xs ++ ys) = none := by
  simp only [replay, List.foldl_append] at *
  rw [bad]
  induction ys with
  | nil => rfl
  | cons f ys ih => exact ih

theorem exactLength {b n : Nat} {xs : List Fact} (ok : replay b xs = some n) :
    xs.length = n := by
  rw [((prefixLaw b xs n).mp ok).2]
  simp [path]

theorem sameBatch {b n : Nat} {xs : List Fact} {f : Fact}
    (ok : replay b xs = some n) (h : f ∈ xs) : f.batch = b ∧ f.good = true := by
  rw [((prefixLaw b xs n).mp ok).2] at h
  obtain ⟨i, _, rfl⟩ := List.mem_map.mp h
  exact ⟨rfl, rfl⟩

-- 1..8 are required before cut. The ninth gate is earned only afterwards.
def stages (b : Nat) (steps gates : List Fact) : Prop :=
  replay b steps = some 9 ∧ replay b gates = some 9

theorem noCutBeforeMigration {b : Nat} {s g : List Fact} (ok : stages b s g) :
    s.take 5 = path b 5 ∧ s[5]? = some ⟨b,6,true⟩ ∧
    s[6]? = some ⟨b,7,true⟩ ∧ s[7]? = some ⟨b,8,true⟩ ∧
    s[8]? = some ⟨b,9,true⟩ ∧ g.take 8 = path b 8 := by
  rw [((prefixLaw b s 9).mp ok.1).2, ((prefixLaw b g 9).mp ok.2).2]
  exact ⟨rfl,rfl,rfl,rfl,rfl,rfl⟩

-- Each row is one unique source after independent identity & interval checks.
structure Row where
  batch : Nat
  key : Nat
  observed : Nat
  oldIssue : Nat
  oldUse : Nat
  gap : Bool
  deriving DecidableEq

def volume : List Row → Nat
  | [] => 0
  | r :: rs => r.oldIssue + r.oldUse + volume rs

def window (b : Nat) (expected : List Nat) (rs : List Row) : Prop :=
  expected ≠ [] ∧ expected.Nodup ∧ (rs.map Row.key).Perm expected ∧
  (∀ r ∈ rs, r.observed > 0 ∧ r.gap = false) ∧ volume rs = 0 ∧ ∀ r ∈ rs, r.batch = b

theorem rowZero {rs : List Row} (h : volume rs = 0) :
    ∀ r ∈ rs, r.oldIssue = 0 ∧ r.oldUse = 0 := by
  induction rs with
  | nil => simp
  | cons a as ih =>
    simp only [volume] at h
    intro r hr
    rcases List.mem_cons.mp hr with e | e
    · subst r; omega
    · exact ih (by omega) r e

theorem completeWindow {b : Nat} {e : List Nat} {rs : List Row} (w : window b e rs) :
    (rs.map Row.key).Nodup ∧ ∀ k ∈ e, ∃ r ∈ rs,
      r.key = k ∧ r.observed > 0 ∧ r.gap = false ∧ r.oldIssue = 0 ∧ r.oldUse = 0 := by
  obtain ⟨_, nd, perm, covered, zero, _⟩ := w
  refine ⟨perm.nodup_iff.mpr nd, ?_⟩
  intro k hk
  obtain ⟨r, hr, eq⟩ := List.mem_map.mp (perm.mem_iff.mpr hk)
  exact ⟨r, hr, eq, (covered r hr).1, (covered r hr).2, rowZero zero r hr⟩

-- Indices 0..8 are receipt order, not elapsed wall time. Causal clocks
-- are separate from display order. Authorization is a further input.
structure Order where
  batch : Nat
  step : Nat → Nat
  gate : Nat → Nat
  accept : Nat
  migrationPermit : Nat
  cutPermit : Nat

def ordered (o : Order) : Prop :=
  (∀ i < 8, o.step i < o.step (i+1)) ∧
  (∀ i < 8, o.gate i ≤ o.step 4) ∧
  o.step 7 < o.gate 8 ∧ o.gate 8 ≤ o.step 8 ∧ o.step 8 < o.accept ∧
  o.migrationPermit < o.step 3 ∧ o.cutPermit < o.step 5 ∧ o.step 3 < o.gate 6 ∧ o.step 3 < o.gate 3

theorem noEarlyActivation {o : Order} (h : ordered o) :
    o.step 3 < o.step 5 ∧ o.step 5 < o.step 7 ∧
    (∀ i < 8, o.gate i < o.gate 8) ∧ o.gate 8 < o.accept := by
  obtain ⟨step, pre, late, recon, accepted, _, _⟩ := h
  have x := step 3 (by decide)
  have y := step 4 (by decide)
  have z := step 5 (by decide)
  have t := step 6 (by decide)
  simp only [Nat.reduceAdd] at x y z t
  refine ⟨by omega, by omega, ?_, by omega⟩
  intro i hi
  have := pre i hi
  omega

theorem windowAfterMigration {o : Order} (h : ordered o) :
    o.step 3 < o.gate 6 ∧ o.gate 6 ≤ o.step 4 :=
  ⟨h.2.2.2.2.2.2.2.1, h.2.1 6 (by decide)⟩

def witness (b : Nat) : Order := ⟨b, fun i => 10 * i + 5, fun i => if i < 8 then 36+i else 80, 86, 34, 54⟩

theorem possibleOrder (b : Nat) : ordered (witness b) := by
  simp [ordered, witness]
  <;> intros <;> try split
  all_goals omega

structure Record where
  batch : Nat
  steps : List Fact
  gates : List Fact
  timing : Order
  ownerOK : Bool
  reviewOK : Bool

-- Raw envelopes, trust, freshness, identity, permissions and causal timestamps
-- are independently checked before admitting these facts.
def effective (b : Nat) (records : List Record) (expected : List Nat) (rows : List Row) : Prop :=
  window b expected rows ∧ ∃ r, records = [r] ∧ r.batch = b ∧
    r.ownerOK = true ∧ r.reviewOK = true ∧ r.timing.batch = b ∧ ordered r.timing ∧ stages b r.steps r.gates

theorem noSplicing {b : Nat} {r : Record} {keys : List Nat} {rs : List Row}
    (h : effective b [r] keys rs) : r.batch = b ∧
    r.steps = path b 9 ∧ r.gates = path b 9 ∧ r.timing.batch = b ∧ ∀ x ∈ rs, x.batch = b := by
  obtain ⟨w, q, e, hb, _, _, t, _, s, g⟩ := h
  have : r = q := by simpa using e
  subst q
  exact ⟨hb, ((prefixLaw b _ _).mp s).2, ((prefixLaw b _ _).mp g).2, t, w.2.2.2.2.2⟩

theorem invalidated {r : Record} {keys : List Nat} {rs : List Row} {b c : Nat}
    (h : effective b [r] keys rs) (ne : b ≠ c) : ¬ effective c [r] keys rs :=
  fun k => ne ((noSplicing h).1.symm.trans (noSplicing k).1)

theorem noDuplicates (b : Nat) (r s : Record) (rest : List Record)
    (keys : List Nat) (rows : List Row) : ¬ effective b (r::s::rest) keys rows := by
  simp [effective]

def disclose (eligible scope fresh : Prop) := eligible ∧ scope ∧ fresh

theorem revocationStops {eligible scope fresh : Prop} (revoked : ¬ fresh) :
    ¬ disclose eligible scope fresh := fun d => revoked d.2.2

-- Non-vacuity: a complete batch can exist while protected reads remain closed.
theorem attainable (b : Nat) :
    ∃ r ks rs, effective b [r] ks rs ∧ ¬ disclose (effective b [r] ks rs) False True := by
  let r : Record := ⟨b,path b 9,path b 9,witness b,true,true⟩
  refine ⟨r, [0], [⟨b,0,1,0,0,false⟩], ?_, fun h => h.2.1⟩
  refine ⟨?_,r,rfl,rfl,rfl,rfl,rfl,possibleOrder b,?_,?_⟩
  · simp [window, volume]
  · exact (prefixLaw b _ 9).mpr ⟨by decide,rfl⟩
  · exact (prefixLaw b _ 9).mpr ⟨by decide,rfl⟩

end Activation

#print axioms Activation.nextPath
#print axioms Activation.prefixLaw
#print axioms Activation.noRepairByAppending
#print axioms Activation.exactLength
#print axioms Activation.sameBatch
#print axioms Activation.noCutBeforeMigration
#print axioms Activation.rowZero
#print axioms Activation.completeWindow
#print axioms Activation.noEarlyActivation
#print axioms Activation.windowAfterMigration
#print axioms Activation.possibleOrder
#print axioms Activation.noSplicing
#print axioms Activation.invalidated
#print axioms Activation.noDuplicates
#print axioms Activation.revocationStops
#print axioms Activation.attainable
```
