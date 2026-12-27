"""Exercise the real HTTP stack with a private, container-only mock SMS inbox."""
import json
import secrets
import subprocess
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE='http://127.0.0.1:5173/api/v1/auth/'


def call(path, data=None, token=None, expected=200):
    headers={'Content-Type':'application/json'}
    if token:
        headers['Authorization']='Bearer '+token
    req=Request(BASE+path, None if data is None else json.dumps(data).encode(),headers)
    try:
        with urlopen(req,timeout=15) as res:
            status,body=res.status,res.read()
    except HTTPError as err:
        status,body=err.code,err.read()
    if status!=expected:
        raise AssertionError(f'{path}: expected {expected}, got {status}')
    return json.loads(body) if body and status<300 else {}


def issue(login, purpose):
    data=dict(loginId=login,purpose=purpose)
    assert call('otp',data,expected=202)==call('otp',dict(data,loginId='NOACCOUNT'),expected=202)
    return subprocess.check_output(['docker','compose','exec','-T','api','cat',
                                    '/tmp/mock-sms/'+login],text=True).strip()


def activate(login,role):
    code=issue(login,'activate')
    password=secrets.token_urlsafe(20)
    data=dict(loginId=login,purpose='activate',password=password,code=code)
    call('password',dict(data,code='000000'),expected=401)
    call('password',data,expected=204)
    call('password',data,expected=401)
    result=call('login',dict(loginId=login,password=password,role='ADMIN'))
    assert result['role']==role
    return result['token'],password


if __name__=='__main__':
    call('me',expected=401)
    call('workspace',expected=401)
    student,old=activate('24CSE001','STUDENT')
    assert call('me',token=student)['sourceId']=='STU0121'
    workspace=call('workspace',token=student)
    assert workspace['termId']=='2026-1'
    assert len(workspace['options'])==1
    assert workspace['options'][0]['sectionId']=='CSE-2024-A-5'
    assert 'CSE-501' in workspace['options'][0]['subjects']
    headers={'Authorization':'Bearer '+student,'Content-Type':'application/json'}
    req=Request(BASE+'density',b'{"density":"compact"}',headers,method='PUT')
    with urlopen(req,timeout=15) as res:
        assert res.status==204
        cookie=res.headers['Set-Cookie']
        assert 'HttpOnly' in cookie and 'SameSite=Strict' in cookie
    headers['Cookie']=cookie.split(';')[0]
    with urlopen(Request(BASE+'workspace',headers=headers),timeout=15) as res:
        assert json.load(res)['compact'] is True
    call('students/STU0121',token=student)
    call('students/STU0122',token=student,expected=403)
    teacher,_=activate('FAC011','TEACHER')
    choices=call('workspace',token=teacher)['options']
    assert any(c['sectionId']=='CSE-2024-A-5' and c['subjects']==['CSE-501'] for c in choices)
    assert set(call('students/STU0121',token=teacher))=={'studentId','collegeId','sectionId','name'}
    call('students/STU0601',token=teacher,expected=403)
    admin,_=activate('ADM001','ADMIN')
    call('students/STU0601',token=admin)
    call('logout',{},admin,204)
    call('me',token=admin,expected=401)
    subprocess.run(['docker','compose','--profile','setup','run','--rm','seed',
                    'python','/seed/provision.py'],check=True)
    call('me',token=student)
    new=secrets.token_urlsafe(20)
    code=issue('24CSE001','reset')
    call('password',dict(loginId='24CSE001',purpose='reset',code=code,password=new),expected=204)
    call('me',token=student,expected=401)
    call('login',dict(loginId='24CSE001',password=old),expected=401)
    call('login',dict(loginId='24CSE001',password=new))
    code=issue('24CSE002','activate')
    attempt=dict(loginId='24CSE002',purpose='activate',password=new,code='000000')
    for _ in range(5):
        call('password',attempt,expected=401)
    call('password',dict(attempt,code=code),expected=401)
    print('Authentication, provisioning, OTP and record scopes passed')
