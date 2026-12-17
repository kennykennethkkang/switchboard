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
if '--stale' in argv:
    # Another job's finished rollout, held open the way Codex reads old ones at start.
    old = open(os.path.join(home, 'rollout-2026-12-10T00-00-00-01a00000-0000-7000-8000-000000000009.jsonl'), 'w+')
    for row in ({'type': 'session_meta', 'payload': {'id': 'o', 'timestamp': '2026-12-10T08:00:00.000Z'}},
                {'type': 'response_item', 'payload': {'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': argv[-1]}]}},
                {'type': 'event_msg', 'payload': {'type': 'task_started'}},
                {'type': 'event_msg', 'payload': {'type': 'task_complete', 'last_agent_message': 'old report'}}):
        old.write(json.dumps(row) + '\n')
    old.flush()
    time.sleep(3)
path = os.path.join(home, 'rollout-2026-12-14T00-00-00-01a00000-0000-7000-8000-000000000001.jsonl')
f = open(path, 'a')
def put(row):
    f.write(json.dumps(row) + '\n')
    f.flush()
put({'type': 'session_meta', 'payload': {'id': 'x', 'session_id': 'x', 'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())}})
put({'type': 'response_item', 'payload': {'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': argv[-1]}]}})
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
