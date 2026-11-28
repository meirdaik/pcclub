"""Pure domain logic for loyalty tiers, cashback calculation, and tournament brackets.

Zero I/O, zero database dependencies — easy to test exhaustively.
"""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class LoyaltyTierInfo:
    tier: str
    cashback_pct: int
    badge_color: str
    lifetime_spend_kzt: int
    next_tier: str | None
    next_threshold_kzt: int | None
    progress_pct: int


_TIERS: tuple[tuple[str, int, int, str], ...] = (
    ("Bronze", 0, 0, "#cd7f32"),
    ("Silver", 10_000, 5, "#cbd5e1"),
    ("Gold", 30_000, 10, "#fbbf24"),
    ("Immortal VIP", 80_000, 15, "#c084fc"),
)


def compute_loyalty_tier(lifetime_spend_kzt: int) -> LoyaltyTierInfo:
    """Compute a player's loyalty tier and progress toward the next tier."""
    spend = max(0, int(lifetime_spend_kzt))
    current_idx = 0
    for idx, (_name, threshold, _pct, _color) in enumerate(_TIERS):
        if spend >= threshold:
            current_idx = idx

    tier_name, current_threshold, cashback_pct, badge_color = _TIERS[current_idx]
    if current_idx + 1 < len(_TIERS):
        next_name, next_threshold, _np, _nc = _TIERS[current_idx + 1]
        span = max(1, next_threshold - current_threshold)
        progress = min(100, max(0, int(((spend - current_threshold) / span) * 100)))
    else:
        next_name = None
        next_threshold = None
        progress = 100

    return LoyaltyTierInfo(
        tier=tier_name,
        cashback_pct=cashback_pct,
        badge_color=badge_color,
        lifetime_spend_kzt=spend,
        next_tier=next_name,
        next_threshold_kzt=next_threshold,
        progress_pct=progress,
    )


def calculate_cashback_kzt(deposit_kzt: int, lifetime_spend_kzt: int) -> int:
    """Return whole-tenge loyalty cashback bonus for a positive deposit."""
    if deposit_kzt <= 0:
        return 0
    info = compute_loyalty_tier(lifetime_spend_kzt)
    if info.cashback_pct <= 0:
        return 0
    return (int(deposit_kzt) * info.cashback_pct) // 100


def _round_label(num_matches: int) -> str:
    if num_matches == 1:
        return "Grand Final"
    if num_matches == 2:
        return "Semifinals"
    if num_matches == 4:
        return "Quarterfinals"
    return f"Round of {num_matches * 2}"


def build_single_elimination_bracket(teams: list[str]) -> list[dict[str, Any]]:
    """Build a seeded single-elimination tournament bracket (pads to power of 2 with BYEs)."""
    clean_teams = [t.strip() for t in teams if t and t.strip()]
    if len(clean_teams) < 2:
        raise ValueError("At least 2 teams are required to start a tournament bracket")

    size = 2
    while size < len(clean_teams):
        size *= 2

    padded: list[str | None] = list(clean_teams) + [None] * (size - len(clean_teams))
    rounds: list[dict[str, Any]] = []

    # Round 0 matches
    r0_matches: list[dict[str, Any]] = []
    match_count = size // 2
    for i in range(match_count):
        team_a = padded[i]
        team_b = padded[size - 1 - i]
        winner: str | None = None
        status = "READY"
        if team_a and not team_b:
            winner = team_a
            status = "BYE"
        elif team_b and not team_a:
            winner = team_b
            status = "BYE"
        r0_matches.append(
            {
                "id": f"r0-m{i}",
                "team_a": team_a,
                "team_b": team_b,
                "winner": winner,
                "status": status,
            }
        )
    rounds.append(
        {
            "round_index": 0,
            "round_name": _round_label(match_count),
            "matches": r0_matches,
        }
    )

    # Subsequent placeholder rounds
    r_idx = 1
    while match_count > 1:
        match_count //= 2
        next_matches: list[dict[str, Any]] = []
        for i in range(match_count):
            next_matches.append(
                {
                    "id": f"r{r_idx}-m{i}",
                    "team_a": None,
                    "team_b": None,
                    "winner": None,
                    "status": "PENDING",
                }
            )
        rounds.append(
            {
                "round_index": r_idx,
                "round_name": _round_label(match_count),
                "matches": next_matches,
            }
        )
        r_idx += 1

    # Propagate any Round 0 BYE winners into Round 1
    if len(rounds) > 1:
        for i, m in enumerate(rounds[0]["matches"]):
            if m["winner"]:
                target = rounds[1]["matches"][i // 2]
                if i % 2 == 0:
                    target["team_a"] = m["winner"]
                else:
                    target["team_b"] = m["winner"]
                if target["team_a"] and target["team_b"]:
                    target["status"] = "READY"

    return rounds


def advance_bracket_winner(
    rounds: list[dict[str, Any]], match_id: str, winner: str
) -> tuple[list[dict[str, Any]], str | None]:
    """Record match winner and advance them into the next round. Returns (rounds, champion)."""
    import copy

    updated = copy.deepcopy(rounds)
    found = False
    champion: str | None = None

    for r_idx, rnd in enumerate(updated):
        for m_idx, match in enumerate(rnd["matches"]):
            if match["id"] == match_id:
                if winner not in (match["team_a"], match["team_b"]):
                    raise ValueError(f"Winner '{winner}' is not a participant in match {match_id}")
                match["winner"] = winner
                match["status"] = "COMPLETED"
                found = True

                if r_idx + 1 < len(updated):
                    next_match = updated[r_idx + 1]["matches"][m_idx // 2]
                    if m_idx % 2 == 0:
                        next_match["team_a"] = winner
                    else:
                        next_match["team_b"] = winner
                    if next_match["team_a"] and next_match["team_b"]:
                        next_match["status"] = "READY"
                else:
                    champion = winner
                break
        if found:
            break

    if not found:
        raise ValueError(f"Match '{match_id}' not found in bracket")

    return updated, champion
