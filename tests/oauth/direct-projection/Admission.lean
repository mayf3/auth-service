/- Exact scope projection for a direct machine request at the pinned 1.18.0 source.
   Inputs are normalized scope atoms and the selected audience's grant row, after
   checking the client. The grant and identity validity predicates are supplied
   facts. No token signing, storage isolation, business policy or liveness claim. -/
namespace WorkflowAdmission

inductive Profile | agent | service deriving DecidableEq
inductive Audience | workflow | scheduler | resolution | notification | agentWake deriving DecidableEq
inductive Scope | schedulerAdmin | schedulerAudit | read | execute | admin | resolve | deliver | wake | invented deriving DecidableEq

def profileAllowed : Profile → Audience → Bool
  | .agent, .scheduler | _, .workflow | .agent, .resolution | .service, .notification => true
  | _, _ => false

def registered : Audience → Scope → Bool
  | .workflow, .read | .workflow, .execute | .workflow, .admin
  | .resolution, .resolve | .notification, .deliver
  | .scheduler, .schedulerAdmin | .scheduler, .schedulerAudit => true
  | _, _ => false

structure Input where
  profile : Profile
  current : Bool
  sound : Bool
  granted : List Scope

def admit (i : Input) (a : Audience) (q : List Scope) : Bool :=
  i.current && i.sound && profileAllowed i.profile a &&
    decide (q ≠ []) && decide q.Nodup &&
    q.all (fun s => registered a s && decide (s ∈ i.granted))

def project (i : Input) (a : Audience) (q : List Scope) : Option (List Scope) :=
  if admit i a q then some q else none

theorem exact_projection (i : Input) (a : Audience) (q result : List Scope) :
    project i a q = some result ↔
      i.current = true ∧ i.sound = true ∧ profileAllowed i.profile a = true ∧
      q ≠ [] ∧ q.Nodup ∧
      (∀ s ∈ q, registered a s = true ∧ s ∈ i.granted) ∧ q = result := by
  simp [project, admit, List.all_eq_true, and_assoc]

theorem no_partial (i : Input) (a : Audience) (q : List Scope) (s : Scope)
    (requested : s ∈ q) (absent : s ∉ i.granted) : project i a q = none := by
  cases h : project i a q with
  | none => exact rfl
  | some v =>
    obtain ⟨_, _, _, _, _, all, _⟩ := (exact_projection i a q v).mp h
    exact False.elim (absent (all s requested).2)

theorem mixed_exact (i : Input) :
    admit i .workflow [.execute, .read] =
      (admit i .workflow [.execute] && admit i .workflow [.read]) := by
  cases i with
  | mk p x y g => cases x <;> cases y <;> simp [admit, profileAllowed, registered, List.nodup_cons]

def actor (grants : List Scope) : Input := ⟨.agent, true, true, grants⟩

-- Read succeeds with identical projected output in two worlds with opposite
-- execution results. Even a total classifier on the full scope list fails.
theorem read_underdetermines_execute :
    ¬ ∃ f : Option (List Scope) → Bool, ∀ i : Input,
      f (project i .workflow [.read]) = admit i .workflow [.execute] := by
  rintro ⟨f, h⟩
  have h₁ := h (actor [.read])
  have h₂ := h (actor [.read, .execute])
  change f (some [.read]) = false at h₁
  change f (some [.read]) = true at h₂
  rw [h₁] at h₂
  contradiction

theorem independent_absence :
    admit (actor [.execute]) .workflow [.read] = false ∧
    admit (actor [.execute]) .workflow [.execute] = true ∧
    admit (actor [.admin]) .workflow [.execute] = false := by decide

theorem wrong_profiles (g : List Scope) (x y : Bool) :
    admit ⟨.agent,x,y,g⟩ .notification [.deliver] = false ∧
    admit ⟨.service,x,y,g⟩ .resolution [.resolve] = false := by
  simp [admit, profileAllowed]

-- In the modeled slice, workflow.execute is registered only at svc-workflow.
-- A receiver's choice to reuse verifier machinery cannot change registration.
theorem execute_pins_audience (i : Input) (a : Audience) (q : List Scope)
    (ok : admit i a q = true) (asked : Scope.execute ∈ q) : a = .workflow := by
  have out : project i a q = some q := by simp [project, ok]
  obtain ⟨_, _, _, _, _, all, _⟩ := (exact_projection i a q q).mp out
  have reg := (all .execute asked).1
  cases a <;> simp_all [registered]

-- This audience is absent in this version. A future registry requires a new comparison.
theorem no_implicit_wake (i : Input) (q : List Scope) :
    admit i .agentWake q = false := by
  cases i with
  | mk p x y g => cases p <;> simp [admit, profileAllowed]

-- A receiver can independently deny a direct execution token. RP permission
-- is an independent parameter, not a claim about any actual receiver.
def mayProceed (i : Input) (receiver : Bool) : Bool :=
  admit i .workflow [.execute] && receiver

theorem receiver_is_independent (i : Input)
    (h : admit i .workflow [.execute] = true) :
    mayProceed i false ≠ mayProceed i true := by
  simp [mayProceed, h]

#print axioms exact_projection
#print axioms no_partial
#print axioms mixed_exact
#print axioms read_underdetermines_execute
#print axioms independent_absence
#print axioms wrong_profiles
#print axioms execute_pins_audience
#print axioms no_implicit_wake
#print axioms receiver_is_independent
end WorkflowAdmission
