"""Bootstrap empty local development databases. No replace, delete or drop."""
import os
from provision import provision
from collections import Counter, defaultdict
from pymongo import MongoClient
from generate import records
from schema import ERP, APP, INDEXES, schema


def main():
    with MongoClient('mongodb://mongo:27017', serverSelectionTimeoutMS=6000) as client:
        erp, app = client.college_erp, client.campus_sentinel
        for db, definitions in ((erp, ERP), (app, APP)):
            if set(db.list_collection_names()).intersection(definitions):
                raise SystemExit(f'{db.name} already initialized or partially populated. Refusing overwrite.')
        for db, definitions in ((erp, ERP), (app, APP)):
            for name, fields in definitions.items():
                coll = db.create_collection(name, validator={'$jsonSchema':schema(name,fields)})
                for spec in INDEXES.get(name,()):
                    keys = ['institutionId',*spec.lstrip('+').split()]
                    coll.create_index([(k,1) for k in keys],unique=spec.startswith('+'))
                if 'expiresAt' in fields:
                    coll.create_index('expiresAt',expireAfterSeconds=0)
        counts = Counter()
        buffers = defaultdict(list)
        for name, doc in records(3 if os.getenv('SEED_SMALL')=='1' else 60):
            buf = buffers[name]
            buf.append(doc)
            counts[name]+=1
            if len(buf)==2000:
                erp[name].insert_many(buf)
                buf.clear()
        for name,buf in buffers.items():
            if buf:
                erp[name].insert_many(buf)
            if erp[name].count_documents({}) != counts[name]:
                raise RuntimeError(f'Count mismatch for {name}')
        provision(erp, app)
        print(dict(counts))


if __name__=='__main__':
    main()
