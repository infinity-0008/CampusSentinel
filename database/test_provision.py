import unittest
from collections import defaultdict
from generate import records
from provision import identities, snapshot


class Collection(list):
    def find(self, query):
        return [row for row in self if all(row[k]==v for k,v in query.items())]


class TestProvision(unittest.TestCase):
    def test_synthetic_roles_and_identity(self):
        erp=defaultdict(Collection)
        for name,doc in records(3):
            if name in ('students','faculty','staff'):
                erp[name].append(doc)
        users=list(identities(erp))
        self.assertEqual(len(users),225)
        self.assertEqual(len({u['loginId'] for u in users}),225)
        self.assertEqual({u['role'] for u in users},{'ADMIN','TEACHER','STUDENT'})
        self.assertTrue(all(u['mobileRef']=='mock:'+u['sourceId'] for u in users))
        self.assertTrue(all('passwordHash' not in u for u in users))
        erp['students'][0]['status']='INACTIVE'
        self.assertFalse(next(identities(erp))['enabled'])

        erp['students'][0]['collegeId']='fac001'
        with self.assertRaises(ValueError):
            snapshot(erp)
