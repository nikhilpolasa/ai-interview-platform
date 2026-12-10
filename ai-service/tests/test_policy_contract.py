import json
from pathlib import Path
import unittest

from app.schemas.adaptive import AdaptiveDecisionRequest
from app.schemas.evaluation import AnswerEvaluationResult
from app.services.adaptive_engine import decide_next_action


class TestPolicyContract(unittest.TestCase):
    def test_shared_node_python_adaptive_boundaries(self):
        path = Path(__file__).resolve().parents[2] / 'backend/tests/fixtures/adaptive-cases.json'
        for case in json.loads(path.read_text(encoding='utf-8')):
            with self.subTest(case=case):
                evaluation = AnswerEvaluationResult(scores=case['scores'], total_score=sum(case['scores'].values()),
                                                    improvements=case['improvements'], strengths=[], feedback='Shared fixture feedback.')
                decision = decide_next_action(AdaptiveDecisionRequest(evaluation=evaluation, followups_used=case['used'], max_followups=case['max']))
                self.assertEqual(decision.action, case['action'])
                focus = next((item.strip() for item in case['improvements'] if item.strip()), None)
                self.assertEqual(decision.focus_area, None if case['action'] == 'advance' else focus)
