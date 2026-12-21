# Kế hoạch tối ưu dự án (16 bước)

Cách dùng: mỗi ngày chọn một bước bên dưới, **copy nguyên khối chữ trong khung** của bước đó và dán vào cuộc trò chuyện mới với Claude. Mỗi khối đã tự chứa đủ thông tin, Claude không cần đọc lại các cuộc trò chuyện cũ.

Mốc JS phải tải lúc mở trang lần đầu (đo sau bước 1-4, trước bước 5; tính theo danh sách preload của từng route trong bản build): trang Dashboard `/` 1.240.316 byte (~381.342 gzip), trang Stock 877.014 byte (~282.324 gzip), trang Login 535.230 byte (~170.054 gzip). Hãy so các bước sau với đúng cách đo này (xem phần ghi chú cuối bước 5).

Mốc đo ban đầu (trước khi tối ưu): JS phía trình duyệt 1.435.144 byte (~424.939 byte gzip), CSS 101.382 byte. typecheck sạch, build chạy được, test 172/176 pass (4 test fail có sẵn từ trước, không liên quan thay đổi: số 68, 170, 172, 176 về "template ships app-env/auth").

Trạng thái:
- Bước 1, 2, 3, 4: ĐÃ XONG (nhánh `optimize/step-1-4`)
- Bước 5: ĐÃ XONG (nhánh `optimize/step-5`, tách từ `optimize/step-1-4`)
- Bước 6: ĐÃ XONG (nhánh `optimize/step-6`, tách từ `optimize/step-5`)
- Bước 7: BỎ QUA (chủ dự án chọn phương án A, giữ nguyên hành vi: màn đăng nhập vẫn hiện lúc chờ kiểm tra đăng nhập)
- Bước 8: ĐÃ XONG (nhánh `optimize/step-8`, tách từ `optimize/step-6`)
- Bước 9: ĐÃ XONG, làm phần lỗ đen (nhánh `optimize/step-9`, tách từ `optimize/step-8`)
- Bước 10: ĐÃ XONG (nhánh `optimize/step-10`, tách từ `optimize/step-9-fix2`)
- Bước 11: ĐÃ XONG (nhánh `optimize/step-11`, sửa thêm ở `optimize/step-11-fix`)
- Bước 12: ĐÃ XONG (nhánh `optimize/step-12`, tách từ `optimize/step-11-fix`)
- Bước 13: CHƯA LÀM
- Bước 14: ĐÃ XONG (nhánh `optimize/step-14`, tách từ `chore/remove-grok-script`; không phụ thuộc Bước 13)
- Bước 15: ĐÃ XONG (5/5 file, nhánh `optimize/step-15-pixel-assistant`)
- Bước 16: ĐÃ XONG (nhánh `optimize/step-16`)

Vá bảo mật (nhánh `chore/security-patch`, tách từ `optimize/step-12`): `better-auth` 1.6.30 → 1.7.31, `vite` 8.2.2 → 8.2.6, cùng các gói `npm audit fix` sửa được; `npm audit` còn 0 cảnh báo. Gỡ `eslint-plugin-prettier` (không được cấu hình lint dùng). Đã thử với Postgres: tài khoản và phiên đăng nhập tạo từ bản cũ vẫn dùng được, schema không đổi. JS tải lúc mở Dashboard tăng khoảng 4,5 KB gzip. Đăng nhập qua Grok (không có nút trên giao diện) đổi đường callback thành `/api/auth/callback/<providerId>`; broker preview của Grok chỉ cho phép đường cũ nên có thể không còn chạy ở đó.

Gỡ đăng nhập Grok (nhánh `chore/remove-grok-login`, tách từ `chore/security-patch`): bỏ plugin `genericOAuth`, popup `/auth/popup`, `providers.ts`, mã bí mật preview; bỏ hàm không ai gọi (`testPixelKey`, `upsertAsset`, `setUsdVnd`, `priceHint`, `UserButton`, `SignedIn`, `SignedOut`, `readSessionToken`, `DialogTrigger`, `DialogClose`). Giữ đăng nhập email, tên cookie, bearer/sign-out. Đã so chữ trên 11 trang (dữ liệu trống) trước và sau: giống hệt. Sau đó (nhánh `chore/remove-grok-script`, tách từ `chore/remove-grok-login`): đã gỡ script `grok.com/grok-app-builder/extensions.js` (và thẻ `grok-project-id`) khỏi phần đầu mọi trang, và xoá cầu nối xem trước (`preview-host-bridge`, `preview-embedder-origin`). Giữ nguyên PWA (manifest, icon, trang cài `?install=1`) và thẻ chia sẻ OG. HTML trang chủ giờ không còn gọi ra ngoài nào.

Ghi chú Bước 14 (nhánh `optimize/step-14`): (a) `public/sw.js`: file trong `/assets/` có mã băm trong tên nên giữ kiểu "có bản lưu thì dùng luôn" (cache-first); file tĩnh khác giữ nguyên tên khi sửa (icon, ảnh nền đăng nhập, font, ảnh trang cài) nay được trả từ bản lưu ngay rồi tự làm mới ngầm (stale-while-revalidate), trước đây bị kẹt bản cũ mãi mãi. Không đụng trang, `/api/`, `/auth/`, manifest, `/sw.js`, yêu cầu không phải GET hay có `Range`. Chỉ lưu phản hồi 200 cùng nguồn, bỏ qua `no-store`/`private`; việc ghi cache đi qua `waitUntil` và có bắt lỗi. Tên cache đổi `v1` sang `v2` nên bản lưu cũ tự bị xoá. Test mới `scripts/sw.test.mjs` (9 test). (b) `ob-phone.png` 103.612 B và `ob-ipad.png` 101.843 B đổi sang webp lossless 55.656 B và 50.460 B (giảm 101.339 B); đã so từng điểm ảnh (kể cả kênh trong suốt) giống hệt bản PNG. `scripts/install-page.html` trỏ sang `.webp`.

Bước 17 (nhánh `optimize/step-17`, tách từ `optimize/step-16`): chat Pixel. (a) Mỗi lượt gọi AI chờ tối đa 30 giây (`AI_REQUEST_TIMEOUT_MS` trong `src/lib/pixel-ai.server.ts`), quá thì bỏ key đó và thử key kế; báo lỗi ghi rõ "quá N giây không phản hồi". Người dùng bấm huỷ vẫn dừng ngay. (b) Tra web chờ tối đa 10 giây (`WEB_SEARCH_TIMEOUT_MS` trong `src/lib/api/pixel.ts`): quá giờ ở bước tìm thì trả lời không kèm nguồn và AI được dặn nói rõ chưa tra được web lần này; riêng bước đọc 2 trang bằng Jina quá giờ thì giữ đoạn trích Tavily đã có. Lỗi khác của tra web giữ nguyên như cũ. (c) Thêm nút Web search (biểu tượng quả địa cầu) trước ô nhập chat: bật thì mọi tin nhắn đều tra web (Tavily rồi đọc 2 trang bằng Jina) dù câu hỏi có dấu hiệu cần tin mới hay không; tắt thì chạy như cũ (tự tra khi câu hỏi có dấu hiệu). Test mới `scripts/pixel-timeout.test.mjs` (6 test). typecheck, lint sạch, build đạt, test 188/192 (4 fail có sẵn). Chưa thử trên trình duyệt thật: cần tự bật/tắt nút Web search và hỏi thử (có kèm nguồn).

---

## BƯỚC 1: Đo mốc ban đầu. ĐÃ XONG

Đã chạy typecheck, test, build và ghi lại số liệu ở phần "Mốc đo ban đầu" phía trên. Phát hiện thêm: lockfile cũ lệch với package.json (đã sửa ở bước 3).

## BƯỚC 2: Xoá file rác, sắp xếp tài liệu. ĐÃ XONG

Đã xoá `0`, `{}`, `temp.txt`, `temp_pixel.txt`, `startup.sh` (cứng đường dẫn /workspace, vô dụng ngoài môi trường Grok). Spec v3.1 và `cautruc.md` chuyển vào `docs/`, README đã cập nhật.

## BƯỚC 3: Gỡ dependency không dùng. ĐÃ XONG

Đã gỡ 21 gói không được import (react-hook-form, cmdk, vaul, react-day-picker, react-table và các gói @radix-ui/* không dùng). Lockfile đã đồng bộ, `npm ci` chạy được. Giữ lại `@tanstack/router-plugin` cho an toàn.

## BƯỚC 4: Xoá code chết. ĐÃ XONG

Đã xoá `src/lib/multiplayer/`, `CalendarBanners.tsx`, `ui/separator.tsx`, `src/engine/selftest.ts`, cùng import và biến thừa theo eslint. Còn 1 cảnh báo lint có chủ đích ở `TxDialog.tsx` (`openLots`), để dành cho bước 11.

---

## BƯỚC 5: Lazy-load các phần nặng trong AppShell. ĐÃ XONG

Đã tạo `src/components/layout/LazyShellParts.tsx` và đổi `AppShell.tsx` dùng nó. Pixel (kèm BlackHole) và Dragon tải lúc trình duyệt rảnh (tối đa ~1 giây sau khi trang hiện). TxDialog, CapitalDialog, BankDialog và Ghi chú (Alt+1) tải ở lần mở đầu tiên, và được tải sẵn lúc rảnh để lần mở đầu không phải chờ. `EditPinDialog` giữ nguyên (nó chỉ 89 dòng và lắng nghe một sự kiện của code khác, tải trễ có thể làm mất hộp nhập PIN).

Kết quả đo JS tải lúc mở trang lần đầu (gzip): Dashboard 381.342 giảm còn 342.935 (-10%), Stock 282.324 giảm còn 238.853 (-15%), Login không đổi (170.393). typecheck, lint sạch, test vẫn 172/176. Chưa thử được trên trình duyệt thật (máy làm việc không tải được trình duyệt), nên người dùng cần tự bấm thử: mở/đóng dialog Giao dịch, Vốn, Bank; Alt+1 mở Ghi chú; Alt+` và Alt+Q mở Pixel; Dragon hiện; thử ngay sau khi tải lại trang.

Cách đo để so sánh về sau: đọc danh sách `preloads` của các route `__root__`, `/_app` và route cần đo trong file `_tanstack-start-manifest_v-*.mjs` của thư mục build `.vercel/output/functions/__server.func`, rồi cộng kích thước các file đó trong `.vercel/output/static`.

## BƯỚC 6: Lazy-load Recharts. ĐÃ XONG

Đã tách phần vẽ của hai biểu đồ ra `NavCapitalChartCanvas.tsx` và `BrokerPieChartCanvas.tsx` (chứa toàn bộ code Recharts, giữ nguyên từng thuộc tính), `NavCapitalChart.tsx` và `BrokerPieChart.tsx` tải chúng trễ bằng `lazy` + `Suspense`, có khung chờ (Skeleton) cùng kích thước (260px cao cho NAV; 176x176 tròn cho biểu đồ tròn). Phần tính số liệu, chú thích, nhãn giữa vòng tròn giữ nguyên ở file chính nên hiện ngay.

Kết quả đo JS tải lúc mở trang lần đầu (gzip): Dashboard 343.479 giảm còn 241.510 (-30%), Stock 239.146 giảm còn 232.351 (-3%), Crypto/ETF/DCDS 239.145 giảm còn 232.351, Login không đổi (~170.5K). Chunk HoldingsTable từ ~354 KB còn ~8 KB; Recharts (~346 KB) giờ là chunk riêng, chỉ tải khi biểu đồ cần vẽ. typecheck, lint sạch, test vẫn 172/176. Chưa thử được trên trình duyệt thật: cần tự mở Dashboard (biểu đồ NAV) và trang Stock tab ALL (2 biểu đồ tròn VPS/SSI) để xem.

(Phần dưới là khối lệnh gốc của bước 6, giữ lại để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi (số liệu, giao diện, chức năng). Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 6: thư viện Recharts chỉ được dùng ở src/components/NavCapitalChart.tsx và BrokerPieChart.tsx nhưng đang nằm trong một file JS ~354 KB (chunk HoldingsTable) tải cùng trang. Chuyển hai biểu đồ này sang lazy-load, có khung chờ (skeleton) cùng kích thước để không bị giật bố cục. Biểu đồ phải hiển thị y hệt như cũ. Đo lại bundle trước/sau và báo tôi.
```

## BƯỚC 7: Tách màn đăng nhập, chỉ tải 1 ảnh nền. BỎ QUA

Đã kiểm tra: màn đăng nhập vốn chỉ tải đúng 1 ảnh nền (ảnh khác chỉ tải khi mở menu đổi mùa) và file LoginScreen chỉ ~3,6 KB gzip, đã tách riêng. `AppShell` dùng LoginScreen làm màn chờ lúc kiểm tra đăng nhập (`isPending`), nên lazy-load gần như không tiết kiệm. Chủ dự án chọn giữ nguyên (phương án A). Nếu sau này muốn bỏ màn đăng nhập nháy lên khi F5 và tiết kiệm 1 ảnh ~65 KB cho người đã đăng nhập thì thay màn chờ bằng khung trống (phương án B, có thay đổi nhìn thấy được).

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 7: LoginScreen đang được AppShell import sẵn dù người đã đăng nhập không cần, và có 8 ảnh nền mùa/ngày-đêm (public/login/*.webp). Hãy tách LoginScreen ra để chỉ tải khi chưa đăng nhập, và đảm bảo chỉ tải đúng 1 ảnh phù hợp mùa/ngày-đêm hiện tại (có thể preload ảnh đó). Giao diện màn đăng nhập và hiệu ứng đổi mùa/giao diện phải y hệt như cũ.
```

## BƯỚC 8: Tự host font. ĐÃ XONG

Đã tải 14 file font woff2 (Be Vietnam Pro 400/500/600/700 và IBM Plex Sans 400/500/600, mỗi loại bộ Latin và bộ tiếng Việt, cùng `unicode-range` như Google, tổng ~232 KB nhưng trình duyệt chỉ tải file nào trang dùng) vào `public/fonts/`, khai báo `@font-face` với `font-display: swap` ở đầu `src/styles.css`, preload 2 file chính (Be Vietnam Pro 400 Latin và tiếng Việt, ~33 KB) ở `src/routes/__root.tsx`, và bỏ 3 dòng Google Fonts (2 preconnect và 1 stylesheet). `--font-mono` thực chất là IBM Plex Sans (không phải font monospace thật), giữ nguyên. Không còn request nào tới fonts.googleapis.com / fonts.gstatic.com. Bộ latin-ext không đưa vào theo yêu cầu. JS không đổi, CSS 104.305 byte. typecheck, lint sạch, test vẫn 172/176. Chưa thử trên trình duyệt thật: cần tự xem chữ (nhất là dấu tiếng Việt, số trong bảng) và tab Network không còn gọi Google Fonts.

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 8: src/routes/__root.tsx đang tải font Be Vietnam Pro và IBM Plex Sans từ Google Fonts (chặn việc hiển thị trang cho đến khi tải xong). Hãy tự host các font này trong public/ (chỉ giữ bộ ký tự Latin và tiếng Việt, đúng các độ đậm đang dùng: Be Vietnam Pro 400/500/600/700, IBM Plex Sans 400/500/600), dùng font-display: swap, preload font chính, và bỏ link Google Fonts. Chữ phải hiển thị y hệt như cũ (kể cả dấu tiếng Việt). Kiểm tra cả font monospace nếu có dùng.
```

## BƯỚC 9: Animation mượt hơn (Dragon, BlackHole). ĐÃ XONG (phạm vi thu hẹp)

Đã kiểm tra code: rồng (`InteractiveDragon`) và lỗ đen (`PixelBlackHole`) vốn đã tạm dừng khi tab ẩn, không gọi setState mỗi khung hình, dọn vòng lặp khi tháo; rồng vẽ bằng SVG (không có canvas nên không có độ phân giải) và đã tự giảm khung hình khi máy chậm. Nên Bước 9 chỉ làm 2 việc ở lỗ đen: (1) khi mở toàn màn hình mà máy chạy chậm kéo dài (khoảng 60 khung liên tiếp dưới ~38 khung/giây) thì tự hạ độ nét canvas 2 → 1,5 → 1 (máy bình thường không bị ảnh hưởng; đã hạ thì giữ đến khi tải lại trang; canvas nhỏ lúc đứng yên không đổi); (2) khi đứng yên (chế độ tiết kiệm) dùng hẹn giờ thay vì gọi lại mỗi nhịp màn hình, tốc độ vẽ giữ nguyên (đã mô phỏng: số lần vẽ y hệt bản cũ; số lần gọi rAF giảm một nửa nhưng cộng thêm số lần hẹn giờ nên tổng số lần đánh thức gần như không đổi, lợi ích nhỏ). Chủ dự án quyết định KHÔNG đổi hành vi theo công tắc `prefers-reduced-motion` (để nguyên như cũ, mục 3 phương án X) và bỏ qua việc gỡ listener toàn cục của rồng (mục 4). typecheck, lint sạch, test vẫn 172/176; JS bundle không đổi đáng kể. Chưa thử trên trình duyệt thật: cần tự xem lỗ đen khi đứng yên, di chuột lên, mở toàn màn hình, đóng lại.

**Sửa thêm sau Bước 9 (lỗi nháy khi đóng chat):** khoảng 1 đến 2 giây sau khi đóng khung chat, canvas toàn màn hình của lỗ đen được thay bằng canvas nhỏ và code xoá sạch hình cũ, làm vòng sao quanh biểu tượng tắt rồi sáng lại (nháy một cái). Lỗi này có sẵn từ trước Bước 9 (bản cũ cũng bị, đã đo trong trình duyệt thật). Đã sửa: khi thu nhỏ canvas thì chép phần hình quanh biểu tượng sang canvas mới và bỏ lệnh xoá trắng ở cuối thời gian giữ toàn màn hình. Đã kiểm chứng trong Chromium: số điểm sáng quanh biểu tượng không còn tụt đột ngột lúc đổi canvas (trước sửa: 36 → 7; sau sửa: 34 → 30, giảm dần tự nhiên).

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 9: src/components/InteractiveDragon.tsx và PixelBlackHole.tsx chạy vòng lặp requestAnimationFrame liên tục. Hãy: tạm dừng khi tab bị ẩn hoặc phần tử ra ngoài màn hình, tôn trọng prefers-reduced-motion, giảm độ phân giải canvas khi máy yếu (giới hạn devicePixelRatio), tránh gọi setState trong mỗi khung hình, dọn sạch timer/listener khi tháo component. Hiệu ứng nhìn phải giống hệt như cũ khi đang hiển thị (cùng tốc độ, cùng hình dạng, cảm ứng chạm vẫn hoạt động).
```

## BƯỚC 10: Giảm gọi API liên tục (polling). ĐÃ XONG

Đã kiểm tra: thư viện TanStack Query (5.101) mặc định đã tự dừng gọi định kỳ khi tab bị ẩn (không ai bật `refetchIntervalInBackground`), và `PixelSettings` là một trang riêng nên chỉ gọi khi trang đang mở (có gọi lại ngay lúc mở vì dữ liệu luôn coi là cũ). Phần thật sự thừa chỉ ở `PixelAssistant` (luôn nằm trong khung ứng dụng): cài đặt Pixel (`pixel-settings`) bị gọi mỗi 10 giây kể cả khi khung chat đóng. Đã đổi thành chỉ gọi mỗi 10 giây khi khung chat đang mở, và gọi ngay một lần lúc vừa mở. Danh sách hội thoại vốn chỉ gọi khi mở lịch sử, giữ nguyên. Mọi thay đổi cài đặt ngay trong ứng dụng đều cập nhật bộ nhớ đệm trực tiếp nên không phụ thuộc vào việc gọi định kỳ; việc gọi định kỳ chỉ có tác dụng khi dữ liệu bị đổi từ nơi khác (thiết bị/tab khác). Đã thử bằng thư viện thật: đóng thì 0 lần gọi, mở thì gọi ngay rồi định kỳ, tab ẩn thì 0, trang Cài đặt mở thì vẫn gọi định kỳ. typecheck, lint sạch, test vẫn 172/176. Chưa thử trên trình duyệt thật: cần tự mở khung chat Pixel (đóng/mở) và trang Cài đặt Pixel.

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 10: src/components/PixelAssistant.tsx (dòng ~393) đang gọi lại API mỗi 10 giây ngay cả khi khung chat đóng, và src/components/pages/PixelSettings.tsx (dòng ~205) cũng gọi mỗi 10 giây. Hãy chỉ gọi định kỳ khi khung/trang đó đang mở và tab đang hiển thị, đồng thời gọi lại ngay một lần khi mở. Dữ liệu người dùng thấy (lịch sử chat, cài đặt Pixel) phải cập nhật đúng như trước.
```

## BƯỚC 11: Giảm vẽ lại thừa. ĐÃ XONG

Đã làm: (a) trong `AppShell`, nội dung trang (`Outlet`) không còn bị vẽ lại khi state của khung ngoài đổi (các phần khác của khung vẫn vẽ lại như cũ); (b) `HoldingsTable`, `AllocChart`, `BrokerPieChart` dùng `memo`, dữ liệu truyền vào từ Dashboard và trang tài sản được giữ ổn định; (c) `NavCapitalChart` chỉ tính lại lịch sử khi dữ liệu đổi hoặc sang ngày mới; (d) `openLots` trong `TxDialog` dùng `useMemo`, hết cảnh báo lint.

Khác biệt nội bộ đã biết ở (d): mở lại form sửa một lệnh Bán, form có thể còn giữ mã của lô mua đã bán hết (bản cũ tự xoá). Theo code thì không ảnh hưởng số liệu: khi lưu, lô không còn mở bị bỏ qua, và sửa lệnh Bán thì server giữ nguyên các lô đã ghép.

typecheck, lint sạch, build chạy được, test 172/176. Chưa thử trên trình duyệt thật: cần tự tạo lệnh Bán có chọn lô T+; mở, đóng rồi mở lại form sửa một lệnh Bán cũ; đổi VND/USD và bộ lọc VPS/SSI ở Dashboard, Stock, Crypto.

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi (mọi con số tài chính phải y hệt). Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 11: (a) AppShell.tsx giữ nhiều state nên mỗi thay đổi làm vẽ lại cả bố cục, hãy tách state ra component con hoặc dùng selector hẹp cho zustand; (b) HoldingsTable, AllocChart, BrokerPieChart chưa dùng memo; (c) NavCapitalChart gọi replayPortfolio ngay trên trình duyệt, hãy bọc bằng useMemo đúng phụ thuộc; (d) sửa cảnh báo lint ở src/components/forms/TxDialog.tsx dòng ~227 (biến openLots bị tạo lại mỗi lần vẽ làm useEffect chạy lại thừa) bằng useMemo, nhưng phải chứng minh hành vi form giao dịch không đổi. Nếu việc sửa làm thay đổi logic, dừng và hỏi tôi.
```

## BƯỚC 12: Dọn CSS. ĐÃ XONG

Đã xoá rule không còn dùng trong `src/styles.css` (887 → 787 dòng; CSS build 104.305 → 102.241 byte): 5 kiểu màn đăng nhập cũ `.login-theme-*`, `.login-noise`, `.tabular`, biến `--login-left`, và phần trang trí `.login-orbs` (vốn luôn bị `display: none`). Ảnh chụp màn đăng nhập (máy tính và điện thoại, sáng/tối, 5 mùa) trước và sau giống hệt. Các trang cần đăng nhập chưa được chụp.

Hiệu ứng tốn tài nguyên (`backdrop-filter`, `blur`, đổ bóng) giữ nguyên: không có cách rẻ hơn mà nhìn không đổi. Không có animation nào trên width/height.

typecheck, lint sạch, build chạy được, test 172/176.

(Khối lệnh gốc giữ lại bên dưới để tham khảo.)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 12: rà src/styles.css (773 dòng): xoá rule/biến không còn được dùng, và với hiệu ứng tốn tài nguyên (blur, backdrop-filter, đổ bóng động, animation trên width/height) hãy đổi sang cách rẻ hơn (transform/opacity) mà nhìn không đổi. Giao diện sáng/tối và các mùa phải giống hệt như cũ. Báo tôi từng thay đổi nhìn thấy được (nếu có).
```

## BƯỚC 13: Giảm tải server và dữ liệu. CHƯA LÀM (ước tính: lớn, cẩn thận nhất)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React, Postgres/PGLite). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi (mọi con số tài chính phải y hệt từng đồng). Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main. TUYỆT ĐỐI không sửa hay xoá các file trong migrations/ đã có; nếu cần index mới thì thêm file migration mới.

Hãy làm BƯỚC 13: src/lib/api/load-snapshot.ts chạy 12 truy vấn lấy toàn bộ lịch sử và mỗi lần gọi lại chạy replayPortfolio (src/engine/replay.ts) từ đầu. Hãy: (a) trước tiên đo thời gian thực tế, (b) đề xuất cách cache theo phiên bản dữ liệu (ví dụ dựa trên thời điểm cập nhật mới nhất) và cách vô hiệu hoá cache khi có thay đổi, kèm các rủi ro, rồi hỏi tôi duyệt trước khi sửa, (c) kiểm tra index DB cho các cột hay lọc/sắp xếp. Phải có bằng chứng đầu ra trước/sau giống hệt (ví dụ so sánh JSON payload của cùng một dữ liệu).
```

## BƯỚC 14: Cache tĩnh và ảnh. ĐÃ XONG (ước tính: nhỏ)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 14: (a) rà public/sw.js (service worker) để cache đúng tài nguyên tĩnh có mã băm và không cache nhầm dữ liệu API hay trang đăng nhập; (b) nén 2 ảnh PNG ~100 KB mỗi ảnh ở public/__grok/install/assets/homescreen/ sang webp nếu trang cài PWA (/?install=1) vẫn hiển thị đúng. Kiểm tra PWA cài đặt vẫn hoạt động.
```

## BƯỚC 15: Tách file quá dài. ĐÃ XONG (5/5)

Theo dõi tiến độ (chỉ đánh dấu **ĐÃ XONG** sau khi tách riêng từng file và đã chạy typecheck, test, build):

| # | File | Trạng thái |
| --- | --- | --- |
| 1 | `src/components/PixelAssistant.tsx` | ĐÃ XONG — tách giao diện hiển thị tin nhắn sang `src/components/pixel-assistant/PixelMessages.tsx`; typecheck, lint, test 184/184 và build đều đạt |
| 2 | `src/components/forms/TxDialog.tsx` | ĐÃ XONG — tách phần chọn lô BUY T+ khi bán sang `src/components/forms/TplusLotMatcher.tsx`; typecheck, lint, test 184/184 và build đều đạt |
| 3 | `src/components/pages/CalendarPage.tsx` | ĐÃ XONG — tách hộp Lịch sử sự kiện sang `src/components/pages/CalendarHistoryDialog.tsx`; typecheck, lint, test 184/184 và build đều đạt |
| 4 | `src/components/pages/AssetPage.tsx` | ĐÃ XONG — tách Lịch sử giao dịch sang `src/components/pages/AssetTransactionHistory.tsx`; typecheck, lint, build đạt; test 180 pass, 4 fail có sẵn |
| 5 | `src/engine/replay.ts` | ĐÃ XONG — tách thành `replay-capital.ts`, `replay-positions.ts`, `replay-corporate-actions.ts`, `replay-transactions.ts`, `replay-holdings.ts`; thêm test khoá kết quả `scripts/replay-golden.test.mjs` (viết và chạy trên code cũ trước khi tách); typecheck, lint, build đạt; test 182 pass, 4 fail có sẵn; so bản cũ và mới trên 20.000 sổ giả lập: khác 0 |

Kiểm tra lại ngày 21/12 (commit `c76f994`): cả nhánh đạt 180 pass, 4 fail; bản trước khi tách cũng fail đúng 4 test đó. File 4 đã so trang cũ và mới trên trình duyệt với dữ liệu mẫu (Stock, Crypto, DCDS, ETF; VND và USD; mở lịch sử, lọc mã, sửa, xoá, thu gọn năm): giống nhau, không tính hiệu ứng biểu đồ tròn.

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ tối ưu, GIỮ NGUYÊN đầu ra và hành vi. Chỗ nào chưa hợp logic thì hỏi tôi. Tôi không biết code, giải thích đơn giản. Trước khi đẩy phải chạy typecheck, test, build và so với mốc (test 172/176 pass, 4 fail có sẵn). Làm trên nhánh mới, không đụng main.

Hãy làm BƯỚC 15, CHỈ MỘT FILE mỗi lần. Thứ tự: (1) src/components/PixelAssistant.tsx (1307 dòng), (2) src/components/forms/TxDialog.tsx (1213 dòng), (3) src/components/pages/CalendarPage.tsx (817 dòng), (4) src/components/pages/AssetPage.tsx (760 dòng), (5) src/engine/replay.ts (1077 dòng, engine tính tiền, CHỈ tách khi đã có đủ test chứng minh kết quả y hệt, nếu thiếu test thì hỏi tôi). Lần này hãy làm file số: [GHI SỐ VÀO ĐÂY]. Chỉ chuyển code sang file mới (tách hook, tách phần giao diện con), không đổi logic. Báo tôi file nào đã tách xong để lần sau làm file kế tiếp.
```

## BƯỚC 16: Rà soát cuối. ĐÃ XONG (ước tính: nhỏ)

```
Dự án: https://github.com/namtran200p/Claude_update (Portfolio Manager, TanStack Start + React). Đọc docs/KE_HOACH_TOI_UU.md ở repo để biết mốc đo và các bước đã làm.

Quy tắc bắt buộc: chỉ kiểm tra, GIỮ NGUYÊN đầu ra và hành vi. Tôi không biết code, giải thích đơn giản.

Hãy làm BƯỚC 16: chạy lại typecheck, lint, test, build; so kích thước bundle với mốc đo ở docs/KE_HOACH_TOI_UU.md (trước: 1.435.144 byte JS, ~424.939 gzip) và lập bảng trước/sau; rà các chỗ còn sót (import thừa, file không dùng, console.log); cập nhật README và docs cho đúng thực tế; tóm tắt cho tôi những gì đã thay đổi và những gì cần tôi tự kiểm tra bằng mắt trên web (danh sách các trang/chức năng nên bấm thử).
```

### Kết quả Bước 16 (21/12/2026)

So `main` (commit `91499db`) với bản sau Bước 15, cùng một cách đo (gzip mức 9 nên số gzip lệch nhẹ so với mốc cũ):

| Đo | main | Sau tối ưu | Thay đổi |
| --- | --- | --- | --- |
| Toàn bộ JS | 1.437.046 (441.746 gzip) | 1.374.047 (433.325 gzip) | -4% |
| JS mở trang Dashboard | 1.240.316 (381.870) | 657.669 (221.114) | -47% |
| JS mở trang Stock | 877.014 (282.818) | 635.259 (211.951) | -28% |
| JS mở trang Login | 535.230 (170.483) | 454.900 (149.272) | -15% |
| CSS | 108.099 (19.565) | 109.165 (19.185) | +1% (gồm khai báo font tự host) |

- typecheck, lint sạch; build đạt; test 182/186, 4 fail có sẵn (template app-env/auth); `npm audit` 0 cảnh báo.
- Mở 13 trang trên bản dev, tắt đăng nhập, dữ liệu trống: chữ giống `main`, không lỗi trang.
- Không còn `console.log`/`debugger` trong `src`. Công cụ `knip` còn liệt kê vài file/hàm không dùng; phần lớn là báo nhầm (`sw.js`, middleware, script), nên không xoá.
- Bước 13 (giảm tải server) CHƯA LÀM.
