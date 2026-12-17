#!/usr/bin/env python3
"""Runs a `codex exec ... -o FILE -` line as Codex's own interactive screen.

Codex runs in a pty owned by this process; Switchboard's job tab attaches over the
unix socket in SWITCHBOARD_CODEX_SCREEN. When the first turn completes, the last
agent message goes to the -o file and the screen closes, as codex exec would.
Any other command line, or a screen that never takes the prompt, runs plain.
"""
import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import termios
import time
from datetime import datetime

START_S = float(os.environ.get('CODEX_SCREEN_START_S', 90))
HEAD = 16 * 1024
TAIL = 2 * 1024 * 1024
SIZE = (40, 120)
# Exec flags the interactive CLI lacks, with how many values each takes.
EXEC_ONLY = {'--skip-git-repo-check': 0, '--color': 1, '--json': 0, '--ephemeral': 0, '-o': 1, '--output-last-message': 1}
# Terminal answers a viewer sends back while replaying old screen bytes; this process answers queries itself.
REPLIES = re.compile(rb'\x1b\[\d+;\d+R|\x1b\[[?>][\d;]*c|\x1b\[\?\d*u|\x1b\[\??[\d;]*\$y|\x1b\]\d+;rgb:[^\x07\x1b]*(?:\x07|\x1b\\)')
ANSI = re.compile(rb'\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-B]|\x1b.')


def split(argv):
    """(interactive argv, -o file) for a codex exec line that reads its prompt from stdin, else None."""
    if len(argv) < 3 or argv[1] != 'exec' or '-' not in argv[2:]:
        return None
    out, last, i = [argv[0]], None, 2
    while i < len(argv):
        a = argv[i]
        name, eq, val = a.partition('=')
        if name in EXEC_ONLY and EXEC_ONLY[name] and eq:
            last = val if name in ('-o', '--output-last-message') else last
            i += 1
        elif a in EXEC_ONLY:
            if a in ('-o', '--output-last-message') and i + 1 < len(argv):
                last = argv[i + 1]
            i += 1 + EXEC_ONLY[a]
        elif a == '-':
            i += 1
        else:
            out.append(a)
            i += 1
    return out, last


def above_home(p):
    """True for the home folder and any folder above it."""
    home = os.path.realpath(os.path.expanduser('~'))
    return (home + '/').startswith(os.path.realpath(p).rstrip('/') + '/')


def trust(tui):
    """-c lines that trust the run's folder for this run only, so the screen skips Codex's folder dialog as exec does."""
    dirs = {os.getcwd()}
    for flag in ('-C', '--cd'):
        if flag in tui[:-1]:
            dirs.add(os.path.abspath(tui[tui.index(flag) + 1]))
    for d in list(dirs):
        try:
            top = subprocess.run(['git', 'rev-parse', '--show-toplevel'], cwd=d, capture_output=True, text=True, timeout=5).stdout.strip()
        except Exception:
            top = ''
        dirs.update(p for p in (top, os.path.realpath(d)) if p)
    # Trusting home or above would trust everything under it.
    dirs = {d for d in dirs if not above_home(d)}
    # A dotted -c key splits on the dots inside a path, so the whole table goes in one value.
    table = ','.join('"%s"={trust_level="trusted"}' % d for d in sorted(dirs) if '"' not in d and '\\' not in d)
    return ['-c', 'projects={%s}' % table] if table else []


def plain(argv, prompt):
    return subprocess.run(argv, input=prompt).returncode


def find_rollout(pgid, t0, prompt):
    """This run's main-thread rollout the screen holds open, found with lsof.

    Codex also holds other jobs' rollouts open (it reads old ones at start), so a
    rollout counts only when it began after t0 and carries this run's prompt.
    """
    mark = json.dumps(prompt.decode('utf-8', 'replace').strip()[:2000], ensure_ascii=False)[1:-1]
    try:
        out = subprocess.run(['lsof', '-b', '-n', '-Fn', '-g', str(pgid)], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return None
    for line in out.splitlines():
        if line.startswith('n') and re.search(r'/rollout-[^/]*\.jsonl$', line):
            try:
                with open(line[1:], encoding='utf-8', errors='replace') as f:
                    meta = json.loads(f.readline()).get('payload', {})
                    began = datetime.fromisoformat(meta['timestamp'].replace('Z', '+00:00')).timestamp()
                    if meta.get('parent_thread_id') or meta.get('forked_from_id') or began < t0 - 5:
                        continue
                    if mark in f.read():
                        return line[1:]
            except Exception:
                pass
    return None


def frames(buf):
    """Complete (type, body) frames from a viewer and the bytes left over."""
    out = []
    while len(buf) >= 5:
        n = struct.unpack('>I', buf[1:5])[0]
        if len(buf) < 5 + n:
            break
        out.append((buf[0:1], buf[5:5 + n]))
        buf = buf[5 + n:]
    return out, buf


def run(argv, prompt, tui, last):
    d = tempfile.mkdtemp(prefix='codex-screen-')
    path = os.path.join(d, 's')
    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(path)
    srv.listen(4)
    pid, fd = pty.fork()
    if pid == 0:
        try:
            fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', SIZE[0], SIZE[1], 0, 0))
            os.environ['TERM'] = 'xterm-256color'
            os.environ['SWITCHBOARD_CODEX_SCREEN'] = path
            os.execvp(tui[0], tui + trust(tui) + ['-c', 'check_for_update_on_startup=false', prompt.decode('utf-8', 'replace')])
        finally:
            os._exit(127)

    def stop(*_):
        try:
            os.killpg(pid, signal.SIGTERM)
        except OSError:
            pass
        raise SystemExit(1)
    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, stop)

    screen = bytearray()
    viewers = {}
    rollout, offset, pending = None, 0, b''
    prompted, done, done_at, scan_at = False, None, 0.0, 0.0
    t0 = time.time()
    try:
        while not done_at or time.time() < done_at + 1:
            ready, _, _ = select.select([fd, srv] + list(viewers), [], [], 0.5)
            if fd in ready:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    data = b''
                if not data:
                    break
                if b'\x1b[6n' in data:
                    os.write(fd, b'\x1b[1;1R')
                screen += data
                if len(screen) > HEAD + TAIL:
                    # shortcut: a viewer that joins after the cut may see a torn frame until the next full redraw.
                    del screen[HEAD:len(screen) - TAIL]
                for v in list(viewers):
                    try:
                        v.sendall(data)
                    except OSError:
                        v.close()
                        viewers.pop(v)
            if srv in ready:
                v, _ = srv.accept()
                v.settimeout(2)
                try:
                    v.sendall(bytes(screen))
                    viewers[v] = b''
                except OSError:
                    v.close()
            for v in [v for v in ready if v in viewers]:
                try:
                    got = v.recv(65536)
                except OSError:
                    got = b''
                if not got:
                    v.close()
                    viewers.pop(v)
                    continue
                todo, viewers[v] = frames(viewers[v] + got)
                for kind, body in todo:
                    if kind == b'i':
                        body = REPLIES.sub(b'', body)
                        if body:
                            os.write(fd, body)
                    elif kind == b'r' and len(body) == 4:
                        cols, rows = struct.unpack('>HH', body)
                        if cols and rows:
                            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
            now = time.time()
            if not rollout and now >= scan_at:
                rollout, scan_at = find_rollout(pid, t0, prompt), now + 2
            if rollout and not done:
                with open(rollout, 'rb') as f:
                    f.seek(offset)
                    chunk = f.read()
                offset += len(chunk)
                lines = (pending + chunk).split(b'\n')
                pending = lines.pop()
                for raw in lines:
                    try:
                        row = json.loads(raw)
                    except ValueError:
                        continue
                    p = row.get('payload') or {}
                    if row.get('type') == 'event_msg' and p.get('type') == 'task_started':
                        prompted = True
                    if row.get('type') == 'event_msg' and p.get('type') == 'task_complete':
                        done, done_at = p, now
                    if row.get('type') == 'event_msg' and p.get('type') == 'turn_aborted' and not done:
                        done, done_at = {'error': {'message': 'Codex job stopped in its screen (%s)' % p.get('reason', 'interrupted')}}, now
            if not prompted and now - t0 > START_S:
                break
    finally:
        for v in viewers:
            v.close()
        srv.close()
        try:
            os.killpg(pid, signal.SIGTERM)
        except OSError:
            pass
        code = 1
        for _ in range(30):
            try:
                got, status = os.waitpid(pid, os.WNOHANG)
            except ChildProcessError:
                break
            if got:
                code = os.waitstatus_to_exitcode(status) if hasattr(os, 'waitstatus_to_exitcode') else 1
                break
            time.sleep(0.1)
        else:
            try:
                os.killpg(pid, signal.SIGKILL)
            except OSError:
                pass
        os.close(fd)
        shutil.rmtree(d, ignore_errors=True)

    if not prompted:
        # The screen never took the prompt (bad flag, a dialog): nothing ran yet, so run it plain.
        print('codex screen: did not start, running codex exec', flush=True)
        return plain(argv, prompt)
    message = (done or {}).get('last_agent_message')
    error = ((done or {}).get('error') or {}).get('message')
    # A turn that ended on an error (a usage limit) can still carry a message from before it: that is no Report.
    if message and not error:
        if last:
            with open(last, 'w') as f:
                f.write(message)
        print(message, flush=True)
        return 0
    if error and message:
        print('Codex stopped before it finished. Its last message:\n' + message, flush=True)
    # Last, so a wrapper that reads only the log tail still sees why it stopped.
    print(error or ANSI.sub(b'', bytes(screen[-4000:])).decode('utf-8', 'replace'), flush=True)
    return code if code > 0 else 1


def main():
    argv = sys.argv[1:]
    parts = split(argv)
    prompt = sys.stdin.buffer.read() if parts else b''
    if not parts or not prompt.strip() or prompt.startswith(b'-') or not shutil.which('lsof') or above_home(os.getcwd()):
        return plain(argv, prompt) if parts else os.execvp(argv[0], argv)
    return run(argv, prompt, *parts)


if __name__ == '__main__':
    sys.exit(main())
