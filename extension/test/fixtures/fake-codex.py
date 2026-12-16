#!/usr/bin/env python3
# Stands in for the interactive codex CLI in codex-screen tests.
import json, os, sys, time
home = os.environ['FAKE_SESSIONS']
argv = sys.argv[1:]
if '--bad' in argv:
    sys.exit(2)
if '--plain' in argv or (argv and argv[0] == 'exec'):
    print('plain run: ' + sys.stdin.read().strip())
    sys.exit(0)
path = os.path.join(home, 'rollout-2026-12-14T00-00-00-01a00000-0000-7000-8000-000000000001.jsonl')
f = open(path, 'a')
def put(row):
    f.write(json.dumps(row) + '\n')
    f.flush()
put({'type': 'session_meta', 'payload': {'id': 'x', 'session_id': 'x'}})
os.system('stty raw -echo')
sys.stdout.write('\x1b[?1049hSCREEN ' + os.environ.get('SWITCHBOARD_CODEX_SCREEN', '-') + '\r\n')
sys.stdout.flush()
if '--stuck' in argv:
    time.sleep(600)
put({'type': 'event_msg', 'payload': {'type': 'task_started'}})
if '--limit' in argv:
    put({'type': 'event_msg', 'payload': {'type': 'task_complete', 'last_agent_message': 'half done', 'error': {'message': "You've hit your usage limit. Try again at 6:47 AM.", 'codex_error_info': 'usage_limit_exceeded'}}})
    time.sleep(600)
if '--abort' in argv:
    put({'type': 'event_msg', 'payload': {'type': 'turn_aborted', 'reason': 'interrupted'}})
    time.sleep(600)
got = sys.stdin.read(3)
put({'type': 'event_msg', 'payload': {'type': 'task_complete', 'last_agent_message': 'prompt=' + argv[-1] + ' got=' + got}})
time.sleep(600)
