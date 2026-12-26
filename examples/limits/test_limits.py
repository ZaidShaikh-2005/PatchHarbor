import unittest
from limits import over_limit


class TestLimits(unittest.TestCase):
    def test_more(self):
        self.assertTrue(over_limit(101, 100))

    def test_less(self):
        self.assertFalse(over_limit(99, 100))
