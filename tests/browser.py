"""Real loopback server, temporary workspace, headless Chromium. No remote browser."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright

def smoke():
    with tempfile.TemporaryDirectory() as d:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        base=f'http://127.0.0.1:{port}'
        child=subprocess.Popen([sys.executable,'-m','harbor','--home',d,'--port',str(port),'serve'])
        try:
            for _ in range(80):
                try:
                    urllib.request.urlopen(base,timeout=1).close()
                    break
                except OSError:
                    time.sleep(.12)
            with sync_playwright() as p:
                browser=p.chromium.launch(executable_path=os.getenv('HARBOR_CHROME') or shutil.which('chromium'),headless=True,args=['--disable-background-networking','--disable-gpu','--disable-dev-shm-usage'])
                page=browser.new_page(viewport={'width':1440,'height':970})
                page.set_default_timeout(12000)
                errors=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
                page.goto(base)
                page.fill('#key',Path(d,'dashboard.key').read_text())
                def click(name):
                    page.get_by_role('button',name=name,exact=True).first.click()
                click('Open dashboard')
                click('Start agent')
                page.get_by_text('Fix #17',exact=False).first.wait_for()
                def capture(name):
                    if os.getenv('HARBOR_SHOTS'):
                        page.locator('#toast').wait_for(state='hidden')
                        page.screenshot(path=os.getenv('HARBOR_SHOTS')+'/'+name+'.png')
                capture('desk')
                click('Review')
                page.get_by_text('Complete diff',exact=True).wait_for()
                click('Approve')
                page.locator('dialog').wait_for(state='hidden')
                click('Memory')
                click('New note')
                page.fill('#mk','style')
                page.fill('#mt','Prefer simple tests')
                click('Save note')
                page.get_by_text('Prefer simple tests',exact=True).wait_for()
                click('Settings')
                page.fill('input[name="daily_limit"]','3')
                click('Save settings')
                page.get_by_text('Settings saved',exact=True).wait_for()
                page.set_viewport_size({'width':390,'height':844})
                for tab in ('Overview','Growth','Activity','Approvals','Memory','Discovery','Settings','Tasks'):
                    click('Menu')
                    page.locator(f'nav button[data-id="{tab}"]').click()
                    page.wait_for_timeout(100)
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),tab
                    if tab=='Overview':
                        capture('mobile')
                click('Emergency stop')
                page.get_by_text('Reset emergency latch',exact=True).first.wait_for()
                click('Lock dashboard') if page.get_by_text('Lock dashboard').is_visible() else None
                assert not errors,errors
                print('PASS Chromium: login, scan, review, memory, settings, eight mobile views, emergency stop')
                browser.close()
        finally:
            child.terminate()
            child.wait(timeout=12)

if __name__=='__main__':
    smoke()
