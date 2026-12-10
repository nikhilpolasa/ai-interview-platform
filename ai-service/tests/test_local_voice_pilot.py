from concurrent.futures import ThreadPoolExecutor
import unittest

import test_contracts  # The existing test bootstrap blocks real provider clients.
from app.local_voice_pilot import PilotDispatchGate


class TestLocalVoicePilot(unittest.TestCase):
    def test_preflight_and_expired_gate_block_before_dispatch(self):
        seen = []
        for authorized, now in [(False, 5), (True, 10), (True, 11)]:
            gate = PilotDispatchGate(authorized, 10, lambda: now, lambda: seen.append(1))
            with self.assertRaises(RuntimeError):
                gate.reserve()
        self.assertEqual(seen, [])

    def test_six_reservations_across_concurrent_calls_including_uncertain_attempts(self):
        seen = []
        gate = PilotDispatchGate(True, 10, lambda: 5, lambda: seen.append(1))

        def attempt(_):
            try:
                gate.reserve()
            except RuntimeError:
                return False
            return True

        with ThreadPoolExecutor(max_workers=8) as executor:
            self.assertEqual(sum(executor.map(attempt, range(24))), 6)
        self.assertEqual(len(seen), 6)
