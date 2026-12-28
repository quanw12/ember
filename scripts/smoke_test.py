"""Smoke test EMBER: onboarding → 2 hồ sơ → kiểm chứng cách ly dữ liệu."""
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:5173'
errors = []


def ok(label: str, cond: bool, detail: str = '') -> None:
    if cond:
        print(f'OK   {label}')
    else:
        errors.append(f'{label} {detail}')
        print(f'FAIL {label} {detail}')


def expect_text(page, text: str, label: str) -> None:
    """Chờ tối đa ~3s cho text xuất hiện — render có thể chậm sau khi chuyển hồ sơ."""
    visible = False
    for _ in range(12):
        try:
            if page.locator(f'text={text}').filter(visible=True).first.is_visible():
                visible = True
                break
        except Exception:
            pass
        page.wait_for_timeout(250)
    ok(label, visible, f'— không thấy "{text}"')


def expect_coach(page, text: str, label: str) -> None:
    """Chỉ đọc bong bóng Coach, tránh trùng số cân trên trang Hôm nay."""
    loc = page.locator('.coach-msg').filter(has_text=text)
    visible = False
    for _ in range(20):
        try:
            if loc.first.is_visible():
                visible = True
                break
        except Exception:
            pass
        page.wait_for_timeout(250)
    ok(label, visible, f'— không thấy "{text}" trong Coach')


def drop_expected_backend_noise(page) -> None:
    """Bỏ lỗi console của probe PocketBase khi UI đã báo máy chủ không phản hồi."""
    try:
        page.wait_for_function(
            """() => document.querySelector('[data-server-state="down"], [data-server-state="up"], [data-server-state="unset"], [data-server-state="loopback"]')""",
            timeout=8000,
        )
    except Exception:
        pass
    if page.locator('[data-server-state="down"]').count() == 0:
        return
    kept = []
    for entry in errors:
        noisy = (
            entry.startswith('CONSOLE-ERROR:')
            and 'Failed to load resource' in entry
            and any(token in entry for token in ('ERR_CONNECTION_REFUSED', 'ERR_FAILED', 'ERR_CONNECTION_RESET'))
        )
        if not noisy:
            kept.append(entry)
    errors[:] = kept


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('EMBER_CHROMIUM_EXECUTABLE') or None)
    page = browser.new_page(viewport={'width': 390, 'height': 844})  # cỡ iPhone 12
    page.on('pageerror', lambda e: errors.append('PAGEERROR: ' + (getattr(e, 'stack', None) or str(e))[:500]))
    page.add_init_script("""window.__errs = []; window.addEventListener('unhandledrejection', e => { const r = e.reason; window.__errs.push('REJECTION: ' + (r && (r.stack || r.message) || String(r))); });""")
    page.on('console', lambda m: errors.append(f'CONSOLE-ERROR: {m.text}') if m.type == 'error' else None)

    # 1) FirstRun — tạo hồ sơ Quân
    page.goto(BASE)
    page.wait_for_load_state('networkidle')
    page.fill('#fname', 'Quân')
    page.click('button:has-text("TẠO HỒ SƠ")')
    page.wait_for_selector('#age', timeout=15000)
    ok('FirstRun → onboarding', True)

    # 2) Onboarding Quân: nam, 70kg, bulking → 75kg
    page.fill('#w', '70')
    page.click('button:has-text("Tiếp tục")')
    page.click('button:has-text("Tiếp tục")')
    page.click('button:has-text("Bulking")')
    page.fill('#tw', '75')
    page.click('button:has-text("Xem kết quả")')
    page.wait_for_selector('button:has-text("BẮT ĐẦU DÙNG EMBER")')
    page.click('button:has-text("BẮT ĐẦU DÙNG EMBER")')
    page.wait_for_load_state('networkidle')
    expect_text(page, 'Quân', 'Hôm nay: lời chào có tên Quân')
    expect_text(page, '75', 'Hôm nay: mục tiêu 75 kg')

    # 2b) Check-in hằng ngày: bấm THẮP LỬA — không cần chụp ảnh
    page.click('button:has-text("THẮP LỬA")')
    page.wait_for_timeout(500)
    expect_text(page, 'Lửa đang cháy', 'Check-in: THẮP LỬA 1 bấm → lửa đang cháy')
    expect_text(page, 'Đã check in', 'Check-in: trạng thái đã check in hôm nay')

    # 3) Tiến trình: ghi cân 71
    page.locator('.tab').filter(has_text='Tiến trình').click()
    page.fill('#pw', '71')
    page.click('button:has-text("Lưu"):visible')
    page.wait_for_timeout(600)
    expect_text(page, '71.0', 'Tiến trình: trung bình trượt 71.0 (log 71 cùng ngày with onboarding 70 → upsert)')

    # 4) Hồ sơ: thêm hồ sơ Lan
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.wait_for_selector('input[placeholder="Tên người mới"]')
    expect_text(page, 'Quân — đang dùng', 'Hồ sơ: Quân đang dùng')
    page.fill('input[placeholder="Tên người mới"]', 'Lan')
    page.click('button:has-text("Thêm")')
    page.wait_for_selector('#age', timeout=15000)
    ok('Thêm Lan → onboarding mới', True)

    # 5) Onboarding Lan: nữ, 55kg, cutting → 50kg
    page.click('button:has-text("Nữ")')
    page.fill('#w', '55')
    page.click('button:has-text("Tiếp tục")')
    page.click('button:has-text("Tiếp tục")')
    page.click('button:has-text("Cutting")')
    page.fill('#tw', '50')
    page.click('button:has-text("Xem kết quả")')
    page.click('button:has-text("BẮT ĐẦU DÙNG EMBER")')
    page.wait_for_load_state('networkidle')
    expect_text(page, 'Lan', 'Hôm nay: lời chào có tên Lan')
    expect_text(page, '50', 'Hôm nay: mục tiêu 50 kg của Lan')
    expect_text(page, '55', 'Hôm nay: bắt đầu 55 kg (dữ liệu Lan)')

    # 6) Chuyển về Quân — dữ liệu phải là của Quân, không phải Lan
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.wait_for_selector('button:has-text("Chuyển")')
    page.click('button:has-text("Chuyển")')
    page.wait_for_load_state('networkidle')
    expect_text(page, 'Quân', 'Chuyển về hồ sơ Quân')
    expect_text(page, '71.0', 'CÁCH LY: Quân vẫn thấy 71.0, không phải 55')
    try:
        leaked = page.locator('text=55 kg').first.is_visible()
        ok('CÁCH LY: không lộ 55 kg của Lan', not leaked)
    except Exception:
        ok('CÁCH LY: không lộ 55 kg của Lan', True)

    # A delayed file read must never overwrite the profile opened in the meantime.
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    with page.expect_download() as download:
        page.get_by_role('button', name='Xuất backup JSON', exact=True).click()
    quan_backup = Path(download.value.path()).read_bytes()
    page.evaluate("""() => {
      const originalText = File.prototype.text;
      File.prototype.text = function() {
        if (this.name !== 'slow-restore.json') return originalText.call(this);
        const file = this;
        return new Promise(resolve => {
          window.__finishBackupRead = () => originalText.call(file).then(resolve);
        });
      };
      const originalConfirm = window.confirm;
      window.__restorePrompts = 0;
      window.confirm = message => {
        if (message.includes('backup này')) { window.__restorePrompts++; return true; }
        return originalConfirm(message);
      };
    }""")
    page.locator('.backup-import input').set_input_files({'name':'slow-restore.json', 'mimeType':'application/json', 'buffer':quan_backup})
    page.wait_for_function('typeof window.__finishBackupRead === "function"')
    page.get_by_role('button', name='Chuyển', exact=True).click()
    page.locator('.today-heading').filter(has_text='Lan').wait_for()
    page.evaluate('window.__finishBackupRead()')
    page.wait_for_timeout(250)
    ok('Backup: không mở xác nhận sau khi hồ sơ đã đổi', page.evaluate('window.__restorePrompts') == 0)
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    with page.expect_download() as download:
        page.get_by_role('button', name='Xuất backup JSON', exact=True).click()
    lan_tables = json.loads(Path(download.value.path()).read_bytes())['tables']
    ok('Backup: Lan không bị ghi đè bằng dữ liệu Quân', lan_tables['profile'][0]['weightKg'] == 55)
    page.get_by_role('button', name='Chuyển', exact=True).click()
    page.locator('.today-heading').filter(has_text='Quân').wait_for()

    # Compressing a photo is async; changing profile must not leak the photo.
    page.locator('.tab').filter(has_text='Tiến trình').click()
    page.evaluate("""() => {
      const original = window.createImageBitmap;
      window.createImageBitmap = (...args) => new Promise((resolve, reject) => {
        window.__finishPhoto = () => original(...args).then(resolve, reject);
      });
    }""")
    page.locator('section[aria-label="Tiến trình"] input[type=file]').set_input_files({'name':'progress.png','mimeType':'image/png','buffer':Path('public/icon-192.png').read_bytes()})
    page.wait_for_function('typeof window.__finishPhoto === "function"')
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.get_by_role('button', name='Chuyển', exact=True).click()
    page.locator('.today-heading').filter(has_text='Lan').wait_for()
    page.evaluate('window.__finishPhoto()')
    page.wait_for_timeout(500)
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    with page.expect_download() as download:
        page.get_by_role('button', name='Xuất backup JSON', exact=True).click()
    lan_tables = json.loads(Path(download.value.path()).read_bytes())['tables']
    ok('Ảnh: không ghi ảnh của Quân sang Lan khi đổi hồ sơ', not lan_tables['photos'])
    page.get_by_role('button', name='Chuyển', exact=True).click()
    page.locator('.today-heading').filter(has_text='Quân').wait_for()

    # 7) Gym: template theo dụng cụ (Quân = full gym)
    page.locator('.tab').filter(has_text='Gym').click()
    page.wait_for_timeout(600)
    expect_text(page, 'Full Body 3 buổi', 'Gym: template Full Body có sẵn')
    expect_text(page, 'PPL 6 buổi', 'Gym: template PPL có sẵn')

    # 7b) RCM kế hoạch: chọn 5 buổi → gợi ý PPLUL, kích hoạt 1 chạm
    page.click('button:has-text("5 buổi")')
    page.wait_for_timeout(400)
    expect_text(page, 'PPLUL 5 buổi', 'RCM: chọn 5 buổi → gợi ý PPLUL')
    # PPLUL đã có sẵn sau seed rev 4 → nút "Dùng"; nếu chưa có thì là "Tạo & dùng"
    page.locator('div.kv', has_text='PPLUL 5 buổi').first.locator('button').first.click()
    page.wait_for_timeout(700)
    expect_text(page, 'ĐANG DÙNG', 'RCM: PPLUL được kích hoạt 1 chạm')

    # 7c) Chi tiết bài tập: card nhóm cơ + mô hình người SVG
    page.click('button:has-text("Thư viện")')
    library = page.locator('section[aria-label="Gym"]')
    results = library.locator('button.kv')
    next_page = library.get_by_role('button', name='Trang sau', exact=True)
    next_page.wait_for()
    ok('Thư viện: tối đa 40 dòng mỗi trang', results.count() == 40)
    next_page.focus()
    page.keyboard.press('Enter')
    page.get_by_text('Bài 41–80 /', exact=False).wait_for()
    ok('Thư viện: chuyển trang đưa focus về kết quả', library.locator('h2:focus').count() == 1)
    exercise = results.first.locator('b').inner_text()
    library.get_by_role('searchbox', name='Tìm bài tập').fill(exercise)
    ok('Thư viện: tìm được bài ở trang sau', results.filter(has_text=exercise).first.is_visible())
    library.get_by_role('searchbox', name='Tìm bài tập').fill('Bench Press')
    page.click('button:has-text("Bench Press")')
    page.wait_for_timeout(700)
    expect_text(page, 'NHÓM CƠ ĐÍCH', 'Chi tiết bài: card nhóm cơ với mô hình SVG')

    # 8) Bấm đủ các tab còn lại — trước đây tab Chạy sập vì orderBy cột không index
    page.locator('.tab').filter(has_text='Chạy').click()
    page.wait_for_timeout(800)
    expect_text(page, 'BẮT ĐẦU CHẠY', 'Tab Chạy: không sập, thấy nút bắt đầu')
    expect_text(page, 'KẾ HOẠCH NHS C25K', 'Tab Chạy: kế hoạch C25K')
    page.locator('.tab').filter(has_text='Tiến trình').click()
    page.wait_for_timeout(600)
    expect_text(page, 'ẢNH PROGRESS', 'Tab Tiến trình: card ảnh progress')
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    page.wait_for_timeout(600)
    expect_text(page, 'NGƯỜI DÙNG TRÊN MÁY NÀY', 'Tab Hồ sơ: card đa hồ sơ')
    page.locator('.tab').filter(has_text='Hôm nay').click()
    page.wait_for_timeout(600)
    expect_text(page, 'Quân', 'Quay lại Hôm nay vẫn ổn')

    # 9) Coach đọc nhật ký thật, trước khi có buổi tập hoàn thành
    page.get_by_role('button', name='Mở Coach').click()
    expect_coach(page, 'Chưa có buổi tập hoàn thành', 'Coach: chưa có buổi hoàn thành')
    expect_coach(page, 'Cân gần nhất: 71 kg', 'Coach: cân 71 kg từ nhật ký')
    page.locator('.coach-panel').get_by_role('button', name='Đóng').click()

    # 10) Buổi tập: RPE và kỹ thuật, rồi Coach đọc volume vừa ghi
    page.locator('.tab').filter(has_text='Gym').click()
    page.click('button:has-text("Thư viện")')
    page.wait_for_selector('button:has-text("BẮT ĐẦU BUỔI TẬP MỚI")')
    # Rapid repeated starts must resolve to a single session.
    page.get_by_role('button', name='BẮT ĐẦU BUỔI TẬP MỚI', exact=True).evaluate('(button) => { button.click(); button.click() }')
    page.wait_for_selector('button:has-text("+ Thêm bài tập")')
    page.click('button:has-text("+ Thêm bài tập")')
    page.get_by_role('heading', name='Thêm bài tập').wait_for()
    page.get_by_label('Tìm bài tập để thêm').fill('Bench Press')
    page.locator('button').filter(has_text='Bench Press').first.click()
    page.get_by_label('Hiệp 1 kg').fill('60')
    page.get_by_label('Hiệp 1 lần').fill('8')
    page.get_by_label('Hiệp 1 RPE').fill('8')
    page.get_by_label('Hiệp 1 kỹ thuật').select_option('drop')
    page.get_by_role('button', name='← Thoát (buổi vẫn được lưu)', exact=True).click()
    page.get_by_role('heading', name='Tuần này đi theo lịch.').wait_for()
    page.reload()
    page.get_by_role('button', name='TIẾP TỤC BUỔI TẬP', exact=True).click()
    ok('Buổi tập: khôi phục kg và số lần sau tải lại', page.get_by_label('Hiệp 1 kg').input_value() == '60' and page.get_by_label('Hiệp 1 lần').input_value() == '8')
    ok('Buổi tập: khôi phục RPE và kỹ thuật', page.get_by_label('Hiệp 1 RPE').input_value() == '8' and page.get_by_label('Hiệp 1 kỹ thuật').input_value() == 'drop')
    page.get_by_label('Hoàn thành hiệp 1').click()
    page.get_by_label('Hiệp 1 kg').fill('65')
    ok('Buổi tập: không tràn ngang', page.evaluate('() => document.documentElement.scrollWidth <= innerWidth'))
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('button:has-text("KẾT THÚC BUỔI")')
    page.wait_for_selector('button:has-text("Xong")')
    expect_text(page, '520', 'Buổi tập: tổng kết lấy kg đã chỉnh 65×8 = 520')
    page.click('button:has-text("Xong")')
    page.locator('.tab').filter(has_text='Hồ sơ').click()
    with page.expect_download() as download:
        page.get_by_role('button', name='Xuất backup JSON', exact=True).click()
    tables = json.loads(Path(download.value.path()).read_bytes())['tables']
    ok('Buổi tập: bắt đầu hai lần chỉ tạo một buổi', len(tables['sessions']) == 1)
    ok('Buổi tập: backup lưu số kg đã chỉnh', len(tables['sets']) == 1 and tables['sets'][0]['kg'] == 65)
    page.locator('.tab').filter(has_text='Hôm nay').click()
    page.get_by_role('button', name='Mở Coach').click()
    page.get_by_role('button', name='Xem tiến độ của tôi').click()
    expect_coach(page, 'Buổi gần nhất', 'Coach: đọc buổi vừa xong')
    expect_coach(page, '520', 'Coach: volume giống tổng kết và backup')
    expect_coach(page, 'không thay huấn luyện viên', 'Coach: gợi ý đọc nhật ký')
    page.get_by_label('Nhắn cho Coach').fill('tay trước tập bài gì')
    page.get_by_role('button', name='Gửi', exact=True).click()
    expect_coach(page, 'Tay trước', 'Coach: nhận tay trước')
    page.get_by_role('button', name='Mở Tay trước trong app').click()
    page.get_by_role('dialog', name='Mô hình cơ thể').wait_for()
    expect_text(page, 'Bắp tay trước', 'Mô hình: thông tin tay trước')
    page.get_by_role('button', name='Đóng mô hình').click()
    page.locator('.tab').filter(has_text='Gym').click()
    page.get_by_role('button', name='Thư viện', exact=True).click()
    page.get_by_role('button', name='BẮT ĐẦU BUỔI TẬP MỚI', exact=True).click()
    page.get_by_role('button', name='+ Thêm bài tập', exact=True).click()
    page.get_by_label('Tìm bài tập để thêm').fill('Bench Press')
    page.locator('button').filter(has_text='Bench Press').first.click()
    expect_text(page, '65×8 @8', 'Buổi tập: hiện RPE của hiệp trước')
    ok('Buổi tập: điền số liệu hiệp trước có RPE', page.get_by_label('Hiệp 1 kg').input_value() == '65' and page.get_by_label('Hiệp 1 lần').input_value() == '8')

    drop_expected_backend_noise(page)
    errors.extend(page.evaluate('window.__errs'))
    browser.close()

print('\n=== KẾT QUẢ ===')
if errors:
    print(f'{len(errors)} VẤN ĐỀ:')
    for e in errors:
        print(' -', e)
    sys.exit(1)
print('TẤT CẢ PASS ✔')
