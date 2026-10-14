
import unittest

from app.schemas.adaptive import AdaptiveDecisionRequest
from app.schemas.evaluation import (
    AnswerEvaluationResult,
    EvaluationScores,
)
from app.services.adaptive_engine import decide_next_action


def make_request(
    accuracy,
    completeness,
    reasoning,
    clarity,
    followups_used=0,
    max_followups=1,
):
    scores = EvaluationScores(
        technical_accuracy=accuracy,
        completeness=completeness,
        reasoning=reasoning,
        clarity=clarity,
    )

    total = accuracy + completeness + reasoning + clarity

    evaluation = AnswerEvaluationResult(
        scores=scores,
        total_score=total,
        strengths=[],
        improvements=["Explain architectural trade-offs."],
        feedback="Evaluation feedback for testing.",
    )

    return AdaptiveDecisionRequest(
        evaluation=evaluation,
        followups_used=followups_used,
        max_followups=max_followups,
    )


class TestAdaptiveEngine(unittest.TestCase):

    def test_strong_answer_advances(self):
        request = make_request(4, 3, 2, 1)

        decision = decide_next_action(request)

        self.assertEqual(decision.action, "advance")

    def test_partial_answer_followup(self):
        request = make_request(3, 2, 1, 1)

        decision = decide_next_action(request)

        self.assertEqual(decision.action, "follow_up")
        self.assertEqual(
            decision.focus_area,
            "Explain architectural trade-offs.",
        )

    def test_incorrect_answer_clarifies(self):
        request = make_request(0, 1, 0, 1)

        decision = decide_next_action(request)

        self.assertEqual(decision.action, "clarify")

    def test_followup_limit(self):
        request = make_request(
            3, 2, 1, 1,
            followups_used=1,
            max_followups=1,
        )

        decision = decide_next_action(request)

        self.assertEqual(decision.action, "advance")

    def test_inconsistent_total_rejected(self):
        request = make_request(3, 2, 1, 1)
        request.evaluation.total_score = 10

        with self.assertRaises(ValueError):
            decide_next_action(request)


if __name__ == "__main__":
    unittest.main()
