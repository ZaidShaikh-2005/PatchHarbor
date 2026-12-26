"""Synthetic local profile and issue data. No GitHub connection."""
from copy import deepcopy
from .policy import digest

def demo():
    files={'bounds.py':'''"""Closed intervals for page filters."""


def contains(value, low, high):
    return low <= value < high
''','test_bounds.py':'''import unittest
from bounds import contains


class TestBounds(unittest.TestCase):
    def test_interior(self):
        self.assertTrue(contains(4, 1, 5))

    def test_outside(self):
        self.assertFalse(contains(6, 1, 5))
'''}
    issue={'repo':'workshop/page-tools','number':17,'title':'Include the upper endpoint of a closed interval',
           'body':'The last page disappears. Expected: bounds.contains(5, 1, 5) == True',
           'comments':['Please keep both endpoints inclusive.'],'related':[], 'state':'open',
           'guidelines':'Include a regression test. AI assistance must be disclosed.', 'guidelines_checked':True,
           'stars':82,'contributors':7,'age_days':1,'response':80,'difficulty':'easy',
           'minutes':25,'language':'Python','topics':['cli','testing'],'labels':['bug','help wanted'],
           'files':files,'sha':digest(files)[:40],'branch':'main','private':False,
           'assigned':False,'license':'MIT','dependencies':[],'created_days':20,'star_delta':8}
    second=deepcopy(issue)
    second.update(number=32,title='Document page numbering conventions',labels=['documentation'],
                  body='Document reusable examples of intervals.',difficulty='medium',minutes=40)
    return [issue,second,issue|{'number':18,'assigned':True}, issue|{'number':20,'guidelines':'No AI contributions.'}]

def profile():
    return {'login':'demo-owner','followers':12,'bio':'','profile_readme':False,
            'projects':[{'repo':'demo-owner/log-trim','description':'Filter noisy CLI logs by severity',
             'topics':['python','cli'],'language':'Python','stars':26,'readme':'# Log Trim\nFilter noisy CLI logs by severity.\n## Usage\npython -m logtrim --help',
             'release':'v0.3','features':['Severity filtering','Plain text input'],'audience':'Python CLI developers'}],
            'discussions':[{'title':'Showcase your Python CLI tools for log filtering','repo':'workshop/cli-club','url':'https://example.invalid/cli','showcase':True}]}
