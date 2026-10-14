
from app.schemas.adaptive import (
    AdaptiveDecisionRequest,
    AdaptiveDecision,
)


def decide_next_action(
    request: AdaptiveDecisionRequest
) -> AdaptiveDecision:

    evaluation = request.evaluation
    scores = evaluation.scores

    # 1. Calculate score from individual criteria.
    calculated_score = (
        scores.technical_accuracy
        + scores.completeness
        + scores.reasoning
        + scores.clarity
    )

    # 2. Reject inconsistent evaluation data.
    if calculated_score != evaluation.total_score:
        raise ValueError(
            "Evaluation total does not match individual scores"
        )

    # 3. Strong performance: advance.
    if calculated_score >= 8:
        return AdaptiveDecision(
            action="advance",
            reason="Answer demonstrates sufficient understanding.",
            focus_area=None,
        )

    # 4. Enforce the maximum follow-up count.
    if request.followups_used >= request.max_followups:
        return AdaptiveDecision(
            action="advance",
            reason="Maximum follow-up limit reached.",
            focus_area=None,
        )

    # 5. Find an actionable improvement area.
    focus_area = next(
        (
            improvement.strip()
            for improvement in evaluation.improvements
            if improvement.strip()
        ),
        None,
    )

    # Avoid generating a follow-up with no grounded focus.
    if focus_area is None:
        return AdaptiveDecision(
            action="advance",
            reason="No specific improvement area available.",
            focus_area=None,
        )

    # 6. Low score: clarify fundamentals.
    if calculated_score <= 4:
        return AdaptiveDecision(
            action="clarify",
            reason="Answer shows significant knowledge gaps.",
            focus_area=focus_area,
        )

    # 7. Partial answer: ask a targeted follow-up.
    return AdaptiveDecision(
        action="follow_up",
        reason="Answer is partially correct but needs elaboration.",
        focus_area=focus_area,
    )
