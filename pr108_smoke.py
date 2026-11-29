"""PR108 isolated startup authentication/transaction acceptance test. Never logs secrets."""
import os
import secrets
import logging

def run(db, passwords, Login, login, auth, logout, PasswordChange, change_password, self_test):
    if os.getenv('RENDER_SERVICE_ID') != 'srv-dc5n3jk9v7es73b7bc90' or os.getenv('L2_EXPECTED_DATABASE') != 'l2_one_pr108_db_direct':
        raise RuntimeError('PR108 smoke test refused outside isolated staging')
    with db() as con:
        if con.execute('SELECT current_database()').fetchone()[0] != 'l2_one_pr108_db_direct':
            raise RuntimeError('PR108 wrong database')
        row = con.execute("SELECT password_hash,must_change_password FROM app_users WHERE username='Ana Paula' AND active").fetchone()
        if not row or not row[1]:
            raise RuntimeError('PR108 smoke requires provisional administrator; no personal password reset attempted')
        if con.execute("SELECT count(*) FROM sessions WHERE username='Ana Paula' AND expires_at>now()").fetchone()[0]:
            raise RuntimeError('PR108 smoke refused with existing admin session')
    for user, password in passwords.items():
        result = login(Login(user=user,password=password))
        header = 'Bearer ' + result['token']
        try:
            assert auth(header, allow_password_change=True) == user
        finally:
            logout(header)
    password = passwords['Ana Paula']
    replacement = secrets.token_urlsafe(48)
    result = login(Login(user='Ana Paula',password=password))
    header = 'Bearer ' + result['token']
    changed = False
    try:
        assert result['mustChangePassword']
        change_password(PasswordChange(currentPassword=password,newPassword=replacement),header)
        changed = True
        result = login(Login(user='Ana Paula',password=replacement))
        header = 'Bearer ' + result['token']
        try:
            assert auth(header) == 'Ana Paula'
            checks = self_test(header)
            assert checks['status'] == 'ok' and checks['transactionRolledBack'] and all(checks['checks'].values())
        finally:
            logout(header)
    finally:
        if changed:
            with db() as con:
                con.execute("UPDATE app_users SET password_hash=%s,must_change_password=true WHERE username='Ana Paula'", (row[0],))
        else:
            logout(header)
    logging.getLogger('uvicorn.error').info('PR108_SMOKE_PASS accounts=%s password_change=ok transaction_rollback=ok production_isolation=ok', len(passwords))
