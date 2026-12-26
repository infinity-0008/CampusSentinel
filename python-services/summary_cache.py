"""Bounded cache for complete numeric summaries only. Authorization is always live."""
from datetime import timedelta
from hashlib import sha256
import json
import logging
from inspect import signature

from campus import identifier

TTL = {'get_attendance_summary': 300, 'get_academic_summary': 900}


def execute(fn, scope, actor, app, now, meta, args, kwargs):
    name = fn.__name__
    meta['cache'] = 'bypass'
    if name not in TTL:
        return fn(scope, *args, **kwargs)

    fields = signature(fn).bind(scope, *args, **kwargs).arguments
    student, term, subject = (identifier(fields[k]) for k in ('student_id', 'term_id', 'subject_id'))
    # Check live assignment, enrollment and offering even for an unexpired entry.
    _, section_id, offering = scope.student(student, term, subject)
    version = str(offering.get('sourceVersion', '1'))
    identity = json.dumps([actor['_id'], actor['role'], actor['sourceId'], section_id])
    query = json.dumps([name, student, term, offering['_id'], subject, 'v1'])
    key = dict(institutionId=actor['institutionId'], scopeKey=identity, queryKey=query)
    cache = app['query_cache']
    try:
        hit = cache.find_one({**key, 'sourceVersion':version, 'expiresAt':{'$gt':now}})
        if hit:
            scope.evidence = hit['evidence']
            meta.update(cache='hit', asOf=hit['asOf'])
            return hit['data']
    except Exception:
        logging.warning('Cache read failed, using source')
        return fn(scope, *args, **kwargs)

    data = fn(scope, *args, **kwargs)
    if data.get('percentage') is None:
        return data
    as_of = now.isoformat()
    meta.update(cache='miss', asOf=as_of)
    document = dict(key, _id=sha256(json.dumps(key, sort_keys=True).encode()).hexdigest(),
                    sourceVersion=version, expiresAt=now+timedelta(seconds=TTL[name]),
                    asOf=as_of, evidence=scope.evidence, data=data, offeringId=offering['_id'])
    try:
        cache.replace_one(key, document, upsert=True)
    except Exception:
        logging.warning('Cache write failed, returning live result')
    return data
