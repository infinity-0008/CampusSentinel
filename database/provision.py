"""Synchronize identities from a complete demo ERP snapshot. No password imports."""


def identities(erp):
    for collection, role, field in [('students','STUDENT','collegeId'),
                                     ('faculty','TEACHER','employeeId'),
                                     ('staff','ADMIN','employeeId')]:
        for doc in erp[collection].find({'institutionId':'INS001'}):
            if collection == 'staff' and doc['role'] != 'ADMIN':
                continue
            source = doc['_id']
            yield dict(_id=f'INS001:{role}:{source}', institutionId='INS001',
                       sourceId=source, loginId=doc[field].strip().upper(), role=role,
                       mobileRef=doc.get('mobileRef') or ('mock:'+source if role=='ADMIN' else None),
                       enabled=doc.get('status','ACTIVE')=='ACTIVE')


def snapshot(erp):
    users=list(identities(erp))
    if not users or len({u['loginId'] for u in users}) != len(users):
        raise ValueError('Missing snapshot or duplicate institutional login')
    return users


def provision(erp, app):
    from pymongo import UpdateOne
    users=snapshot(erp)
    changes=[]
    for u in users:
        key=u.pop('_id')
        changes.append(UpdateOne({'_id':key}, {
            '$set':{**u,'managedBy':'demo-erp'},
            '$setOnInsert':{'status':'PENDING_ACTIVATION','version':0}
        },upsert=True))
    app.users.bulk_write(changes)
    app.users.update_many({'managedBy':'demo-erp','institutionId':'INS001',
                           'loginId':{'$nin':[u['loginId'] for u in users]}},
                          {'$set':{'enabled':False}})
    disabled=app.users.distinct('_id',{'institutionId':'INS001','enabled':False})
    for coll in (app.sessions,app.otp_challenges):
        coll.delete_many({'userId':{'$in':disabled}})
    print(f'Synced {len(users)} ERP identities')


if __name__=='__main__':
    from pymongo import MongoClient
    with MongoClient('mongodb://mongo:27017',serverSelectionTimeoutMS=6000) as client:
        provision(client.college_erp,client.campus_sentinel)
