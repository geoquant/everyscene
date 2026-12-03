---- MODULE Chat ----
EXTENDS Naturals, Sequences
CONSTANT Fixed
VARIABLES active, activeReq, owner, pending, transcript, event
vars == <<active, activeReq, owner, pending, transcript, event>>
Convs == {"a", "b"}
Reqs == {1, 2}
None == 0
Init == /\ active = "a" /\ activeReq = None
        /\ owner = [r \in Reqs |-> "none"] /\ pending = {}
        /\ transcript = [c \in Convs |-> <<>>] /\ event = <<"Init">>
Submit(r) == /\ owner[r] = "none"
             /\ owner' = [owner EXCEPT ![r] = active]
             /\ activeReq' = r /\ pending' = pending \cup {r}
             /\ event' = <<"Submit", r>>
             /\ UNCHANGED <<active, transcript>>
Select(c) == /\ c # active /\ active' = c /\ activeReq' = None
             /\ event' = <<"Select", c>>
             /\ UNCHANGED <<owner, pending, transcript>>
Stale(r) == IF Fixed THEN owner[r] # active ELSE activeReq # None /\ r # activeReq
Deliver(r) == /\ r \in pending /\ pending' = pending \ {r}
              /\ IF Stale(r) THEN UNCHANGED transcript
                 ELSE transcript' = [transcript EXCEPT ![active] = Append(@, r)]
              /\ event' = <<"Deliver", r>>
              /\ UNCHANGED <<active, activeReq, owner>>
Next == \/ \E r \in Reqs : Submit(r) \/ Deliver(r)
        \/ \E c \in Convs : Select(c)
Spec == Init /\ [][Next]_vars
NoCrossTalk == \A c \in Convs : \A i \in 1..Len(transcript[c]) : owner[transcript[c][i]] = c
====
