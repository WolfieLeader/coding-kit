---------------------------- MODULE StateMachine ----------------------------
EXTENDS Naturals

CONSTANTS
  Requests,
  Workers,
  MaxAttempts,
  NoWorker

ASSUME MaxAttempts \in Nat /\ MaxAttempts >= 1
ASSUME NoWorker \notin Workers

VARIABLES
  status,
  owner,
  attempts,
  delivered

vars == <<status, owner, attempts, delivered>>

Statuses == {"pending", "claimed", "succeeded", "failed"}
TerminalStatuses == {"succeeded", "failed"}

TypeOK ==
  /\ status \in [Requests -> Statuses]
  /\ owner \in [Requests -> Workers \cup {NoWorker}]
  /\ attempts \in [Requests -> 0..MaxAttempts]
  /\ delivered \in [Requests -> BOOLEAN]

Init ==
  /\ status = [r \in Requests |-> "pending"]
  /\ owner = [r \in Requests |-> NoWorker]
  /\ attempts = [r \in Requests |-> 0]
  /\ delivered = [r \in Requests |-> FALSE]

Claim(r, w) ==
  /\ status[r] = "pending"
  /\ owner[r] = NoWorker
  /\ attempts[r] < MaxAttempts
  /\ status' = [status EXCEPT ![r] = "claimed"]
  /\ owner' = [owner EXCEPT ![r] = w]
  /\ attempts' = [attempts EXCEPT ![r] = @ + 1]
  /\ UNCHANGED delivered

Complete(r, w) ==
  /\ status[r] = "claimed"
  /\ owner[r] = w
  /\ status' = [status EXCEPT ![r] = "succeeded"]
  /\ owner' = [owner EXCEPT ![r] = NoWorker]
  /\ delivered' = [delivered EXCEPT ![r] = TRUE]
  /\ UNCHANGED attempts

FailAndRequeue(r, w) ==
  /\ status[r] = "claimed"
  /\ owner[r] = w
  /\ attempts[r] < MaxAttempts
  /\ status' = [status EXCEPT ![r] = "pending"]
  /\ owner' = [owner EXCEPT ![r] = NoWorker]
  /\ UNCHANGED <<attempts, delivered>>

FailPermanently(r, w) ==
  /\ status[r] = "claimed"
  /\ owner[r] = w
  /\ status' = [status EXCEPT ![r] = "failed"]
  /\ owner' = [owner EXCEPT ![r] = NoWorker]
  /\ UNCHANGED <<attempts, delivered>>

\* Idempotent duplicate submission for a request already claimed or terminal is a no-op.
DuplicateSubmit(r) ==
  /\ status[r] /= "pending"
  /\ UNCHANGED vars

Done ==
  /\ \A r \in Requests : status[r] \in TerminalStatuses
  /\ UNCHANGED vars

Next ==
  \/ \E r \in Requests, w \in Workers :
       \/ Claim(r, w)
       \/ Complete(r, w)
       \/ FailAndRequeue(r, w)
       \/ FailPermanently(r, w)
  \/ \E r \in Requests : DuplicateSubmit(r)
  \/ Done

Spec == Init /\ [][Next]_vars

\* Safety invariants
MutualExclusion ==
  \A r \in Requests :
    (status[r] = "claimed" <=> owner[r] /= NoWorker)

AttemptBound ==
  \A r \in Requests :
    /\ attempts[r] <= MaxAttempts
    /\ (status[r] /= "pending" => attempts[r] >= 1)

DeliveredMatchesSucceeded ==
  \A r \in Requests :
    delivered[r] <=> (status[r] = "succeeded")

\* Action / temporal properties
MonotonicAttempts ==
  [][\A r \in Requests : attempts'[r] >= attempts[r]]_vars

TerminalStatesSticky ==
  [][\A r \in Requests :
       status[r] \in TerminalStatuses =>
         status'[r] = status[r] /\ delivered'[r] = delivered[r]]_vars
=============================================================================
