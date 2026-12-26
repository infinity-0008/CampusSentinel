"""Transport-independent routing. No model-provided hostnames, tools or actor roles."""
import asyncio
import logging
from hmac import compare_digest
from re import fullmatch

STUDENT = ('student_id', 'term_id')
SUBJECT = (*STUDENT, 'subject_id')
OPERATIONS = {
    'profile': ('students','get_student_profile',STUDENT),
    'search': ('students','search_students',('section_id','query')),
    'attendance': ('students','get_attendance_summary',SUBJECT),
    'attendance-trend': ('students','get_attendance_trend',SUBJECT),
    'low-attendance': ('students','list_low_attendance',('section_id','subject_id','threshold')),
    'fees': ('fees','get_fee_summary',STUDENT),
    'payments': ('fees','get_payment_history',STUDENT),
    'pending-fees': ('fees','list_pending_fees',('section_id',)),
    'marks': ('academics','get_student_marks',SUBJECT),
    'academics': ('academics','get_academic_summary',SUBJECT),
    'academic-trend': ('academics','get_academic_trend',SUBJECT),
}
ERRORS = {'INVALID_INPUT':400, 'UNAUTHORIZED':401, 'FORBIDDEN':403, 'NO_DATA':404,
          'CONFLICT':409, 'SCOPE_TOO_LARGE':422, 'SERVICE_UNAVAILABLE':503, 'TIMEOUT':504}


def failure(code):
    return {'success':False, 'error':code}


def trusted(expected, supplied):
    return len(expected) >= 32 and compare_digest(expected.encode(), supplied.encode())


async def dispatch(op, params, role, call):
    """call(domain, tool, args) must bind the verified session to a fresh transport."""
    if role not in ('ADMIN','TEACHER','STUDENT'):
        return failure('FORBIDDEN')
    if op != 'summary' and op not in OPERATIONS:
        return failure('INVALID_INPUT')
    fields = SUBJECT if op == 'summary' else OPERATIONS[op][2]
    if set(params) != set(fields):
        return failure('INVALID_INPUT')
    for key, value in params.items():
        if key == 'threshold':
            ok = type(value) is int and 0 <= value <= 100
        elif key == 'query':
            ok = isinstance(value,str) and bool(value.strip()) and len(value)<=64
        else:
            ok = isinstance(value,str) and fullmatch('[A-Za-z0-9_-]{1,64}', value)
        if not ok:
            return failure('INVALID_INPUT')

    async def read(part):
        domain, name, names = OPERATIONS[part]
        if domain == 'fees' and role == 'TEACHER':
            return failure('FORBIDDEN')
        try:
            async with asyncio.timeout(6):
                result = await call(domain, name, {k:params[k] for k in names})
            if result.get('success') is True and 'data' in result and 'evidence' in result:
                return result
            if result.get('error') in ERRORS:
                return failure(result['error'])
        except TimeoutError:
            return failure('TIMEOUT')
        except Exception as err:
            logging.warning('Tool %s unavailable (%s)',name,type(err).__name__)
        return failure('SERVICE_UNAVAILABLE')

    if op != 'summary':
        return await read(op)
    parts = ['profile','attendance','academics']
    if role != 'TEACHER':
        parts.append('fees')
    results = dict(zip(parts, await asyncio.gather(*(read(p) for p in parts))))
    for r in results.values():
        if r.get('error') in ('UNAUTHORIZED','FORBIDDEN'):
            return failure(r['error'])
    if not results['profile']['success']:
        return results['profile']
    missing = [k for k,r in results.items() if not r['success'] or
               (k in ('attendance','academics') and r['data'].get('percentage') is None)]
    return dict(success=True, schemaVersion='1.0', data=results, partial=bool(missing),
                incomplete=missing)
