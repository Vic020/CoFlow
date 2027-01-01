"""Check inductive steps and historical witnesses over mathematical integers.

Run with 'uv run --script scripts/prove-invariants.py'. No database or live data.
The models and implementation tests are mapped in docs/RELIABILITY.md.
"""
# /// script
# dependencies = ["z3-solver==4.15.4.0"]
# ///
from z3 import And, Bools, If, Implies, Ints, Not, Or, Solver, sat, unsat


def check(name, conditions, claim, *, counterexample=False):
    solver = Solver()
    solver.add(*conditions, Not(claim))
    result = solver.check()
    if result != (sat if counterexample else unsat):
        raise RuntimeError(f"{name}: {result} " + (str(solver.model()) if result == sat else ""))
    print(name, solver.model() if counterexample else "proved")


# A single report row, serialized. Times in microseconds for PostgreSQL,
# nanoseconds for Go. The old assignment could revive a previously valid edit.
previous, event, stale = Ints("previous event stale")
check("old comment assignment", [previous == 2, stale == 1, event == stale],
      event != stale, counterexample=True)
for store, tick in [("PostgreSQL", 1), ("Memory", 1000)]:
    successor = If(event > previous, event, previous + tick)
    check(f"{store} strict progress and stale rejection", [stale < previous],
          And(successor > previous, stale != successor, successor >= event))
    # On the second serialized write the first writer's expected value is stale.
    expected, second_event = Ints("expected second_event")
    after_first = If(expected == previous, successor, previous)
    after_both = If(expected == after_first,
                    If(second_event > after_first, second_event, after_first + tick),
                    after_first)
    check(f"{store} two serialized edits with one shared precondition", [],
          And(after_both == after_first,
              (after_first == previous) == (expected != previous)))

# For a fixed ID, a reverse fold over the board prepends one task to a suffix.
# The index and first-match scan both start with false on the empty suffix.
match, done, archived, suffix = Bools("match done archived suffix")
eligible = And(done, Not(archived))
inserted = Or(And(match, eligible), And(Not(match), suffix))
scan = If(match, eligible, suffix)
check("blocker index preserves first match", [], inserted == scan)
check("append-only index would misread a reopened duplicate",
      [match, suffix, Not(done)], Or(suffix, And(match, eligible)) == scan,
      counterexample=True)

# Nonempty JSON array of encoded tool groups. A group includes its own []
# and the outer array has one joining comma per adjacent pair.
count, total, head, new = Ints("count total head new")
def encoded(n, size):
    return 2 + size + n - 1


bounds = [count >= 1, total >= 2 * count, new >= 2]
check("evidence append length", bounds,
      encoded(count, total) + 1 + new == encoded(count + 1, total + new))
check("evidence eviction length and termination",
      bounds + [count > 1, head >= 2, total - head >= 2 * (count - 1)],
      And(encoded(count, total) - 1 - head == encoded(count - 1, total - head),
          count - 1 >= 1, count - 1 < count))

# Exact millisecond instants plus fractional nanoseconds. UTC offsets are
# assumed already normalized by Date.parse, as in the web property tests.
ma, mb, fa, fb = Ints("ma mb fa fb")
unit = 1_000_000
bounds = [fa >= 0, fb >= 0, fa < unit, fb < unit]
newer = ma * unit + fa > mb * unit + fb
check("millisecond-only comparison", [ma == mb, ma == 123, fa == 500000, fb == 300000],
      (ma > mb) == newer, counterexample=True)
check("task polling preserves submillisecond order", bounds,
      If(ma == mb, fa > fb, ma > mb) == newer)

# Retry starts at attempt 1. Every enabled transition increases the ordinal.
attempt, limit = Ints("attempt limit")
read, transient = Bools("read transient")
retry = And(read, transient, attempt <= limit)
check("retry budget and write exclusion", [limit >= 0, attempt >= 1, attempt <= limit + 1],
      And(Implies(retry, And(attempt + 1 <= limit + 1, limit - attempt < limit + 1 - attempt)),
          Implies(Or(Not(read), Not(transient)), Not(retry))))

# Day numbers in the Gregorian calendar after converting an instant to a civil
# date. A publication day, observation day and task day need not coincide.
first, last, day, other = Ints("first last day other")
for span in (1, 7, 14):
    index = (day - first) / span
    start = first + index * span
    check(f"milestone unique bucket ({span} days)", [first <= day, day <= last],
          And(index >= 0, start <= day, day < start + span,
              Implies(And(first + other * span <= day, day < first + (other + 1) * span),
                      index == other)))

# The two-pass join uses only rows in the first report snapshot. Induct on
# comments in DB order, assuming unique report IDs and an exact ID index.
visible, present = Bools("visible present")
parent, wanted, slot, at, length = Ints("parent wanted slot at length")
hit = And(present, slot == at)
belongs = And(visible, parent == wanted)
check("report comment join preserves per-report ranks",
      [visible, length >= 0, Implies(parent == wanted, present),
       Implies(present, (slot == at) == (parent == wanted))],
      And(hit == belongs,
          length + If(hit, 1, 0) == length + If(belongs, 1, 0)))
