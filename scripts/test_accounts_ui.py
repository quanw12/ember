"""Real browser registration and account snapshot against a temporary local server."""
import json
import os
import secrets
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b=p.chromium.launch(headless=True, executable_path=os.environ.get('EMBER_CHROMIUM_EXECUTABLE') or None)
    page=b.new_page(viewport={'width':390,'height':900})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    email='ui-'+secrets.token_hex(5)+'@example.test'
    page.goto('http://localhost:5173')
    page.get_by_role('button',name='Đăng ký',exact=True).click()
    page.fill('#account-name','Account demo')
    page.fill('#account-email',email)
    page.fill('#account-password','Demo-password-12345')
    page.get_by_role('button',name='Tạo tài khoản',exact=True).click()
    page.wait_for_selector('#age')
    page.fill('#w','70')
    for name in ['Tiếp tục','Tiếp tục','Xem kết quả','Bắt đầu dùng EMBER']:
        page.get_by_role('button',name=name,exact=True).click()
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    expect(page.get_by_text('Đã đăng nhập: '+email,exact=True)).to_be_visible()
    page.get_by_role('button',name='Lưu lên máy chủ',exact=True).click()
    expect(page.get_by_role('status').filter(has_text='Đã lưu bản sao')).to_be_visible(timeout=15000)
    page.get_by_role('button',name='Đăng xuất',exact=True).click()
    expect(page.locator('#account-email')).to_be_visible()
    page.fill('#account-email',email)
    page.fill('#account-password','Demo-password-12345')
    page.get_by_role('button',name='Đăng nhập email',exact=True).click()
    expect(page.locator('.today-heading')).to_be_visible()
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.once('dialog',lambda d:d.accept())
    page.get_by_role('button',name='Khôi phục từ máy chủ',exact=True).click()
    expect(page.locator('.today-heading')).to_be_visible(timeout=15000)
    # Delayed server restoration must not replace an unrelated local profile.
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.fill('input[placeholder="Tên người mới"]','Other local profile')
    page.get_by_role('button',name='Thêm',exact=True).click()
    page.wait_for_selector('#age')
    page.fill('#w','55')
    for name in ['Tiếp tục','Tiếp tục','Xem kết quả','Bắt đầu dùng EMBER']:
        page.get_by_role('button',name=name,exact=True).click()
    expect(page.locator('.today-heading')).to_contain_text('Other local profile')
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.get_by_role('button',name='Chuyển',exact=True).click()
    expect(page.locator('.today-heading')).to_contain_text('Account demo')
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    pending = {}
    def delay_snapshot(route):
        pending['response'] = route.fetch()
        pending['route'] = route
    page.route('**/api/files/**/ember_backup*',delay_snapshot)
    page.evaluate("""() => {
      window.__restorePrompts = 0;
      const confirm = window.confirm;
      window.confirm = message => {
        if (message.includes('bản sao máy chủ')) { window.__restorePrompts++; return true; }
        return confirm(message);
      };
    }""")
    page.get_by_role('button',name='Khôi phục từ máy chủ',exact=True).click()
    for _ in range(80):
        if 'route' in pending: break
        page.wait_for_timeout(100)
    assert 'route' in pending, 'Did not intercept snapshot file'
    page.get_by_role('button',name='Chuyển',exact=True).click()
    expect(page.locator('.today-heading')).to_contain_text('Other local profile')
    pending['route'].fulfill(response=pending['response'])
    page.wait_for_timeout(300)
    assert page.evaluate('window.__restorePrompts') == 0, 'Delayed restore prompted after switching profile'
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    with page.expect_download() as download:
        page.get_by_role('button',name='Xuất backup JSON',exact=True).click()
    other = json.loads(Path(download.value.path()).read_bytes())['tables']
    assert other['profile'][0]['weightKg'] == 55, 'Account restore overwrote local profile'
    assert not errors, errors
    print('PASS: browser registration, account profile, private snapshot upload, logout, login, restore and delayed restore/profile isolation.')
    b.close()
