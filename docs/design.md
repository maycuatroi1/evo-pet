# Design của evo-pet

Mockup đã duyệt: canvas "evo-pet mockup", https://claude.ai/artifact/JVSZsGXMeMn4qxGorjzPQT. Canvas xếp theo flow:

1. A note reaches you: desktop, tray, app điện thoại, màn khoá iOS, bubble Android, note step và visual, Live Activity
   của step, xem visual trên điện thoại.
2. You act on it: vòng đời note Decide, các note cần hơn một lần bấm, phím tắt và chế độ trình chiếu.
3. Chat, in place of Telegram: chat trên desktop và điện thoại.
4. Set it up: đăng nhập lần đầu, Sources, On screen, Quiet hours, Devices.
5. Pip and the note kit: bảng nhân vật (bấm đổi mood), note kit, payload webhook, component Pip.

Màn hình lệch mockup thì sửa mockup trước, được duyệt rồi mới sửa code.

## Token

| Tên | Giá trị | Dùng cho |
|---|---|---|
| Ink | `#1F2430` | chữ, viền, nút chính |
| Paper | `#FFFBF0` | nền app |
| Pip | `#FF9B5E` | thân Pip |
| Decide | `#FFE27A` | note Decide, đèn Has work |
| Do | `#BDEBD0` | note Do |
| FYI | `#E3DEFF` | note FYI |
| Step | `#CFE3FF` | note Step |
| Urgent | `#F2701F` | bóng và nhãn urgent, đèn Urgent |
| Sending | `#8DB7FF` | đèn Sending và Step |
| Quiet | `#B9C4D2` | đèn Quiet hours, mất kết nối |
| Clear | `#7BD88F` | đèn All clear và Cheer, bước done |

Chữ: Baloo 2 cho tiêu đề, Nunito cho nội dung và nút, JetBrains Mono cho code và mã. Hình khối: viền mực 2px, bo góc
14px, bóng lệch 4 đến 5px màu mực (màu cam với note urgent); trên desktop note nghiêng nhẹ từ -1,5 đến 1,5 độ.

## Cấu trúc một note

- Hàng đầu: nhãn loại (DECIDE, DO, URGENT, STEPS, VISUAL), nguồn, tuổi của note.
- Tiêu đề, rồi tối đa 2 dòng nội dung.
- Nút chính: các option của Decide (option khuyến nghị đứng đầu, có nhãn RECOMMENDED), Done của Do, Ack của Urgent.
- Hàng phụ: Reply (chỉ có ở Decide) và ⋯ (Snooze, Open link, Mute source).
- Vùng bấm tối thiểu 44px; tương phản chữ tối thiểu 4,5:1.

## Pip

| Mood | Khi nào | Chuyển động |
|---|---|---|
| All clear | không còn note | thở, chớp mắt 4 giây một lần, lá đung đưa |
| Has work | còn note mở | nhún nhẹ, mắt liếc lên, note trong túi lắc |
| Urgent | có note urgent hoặc quá hạn | rung 3 giây rồi về Has work với đèn cam; mắt tròn, giọt mồ hôi |
| Sending | câu trả lời đang gửi | nhảy, mắt cười, máy bay giấy bay ra |
| Quiet hours | trong giờ yên lặng | mắt nhắm, thở chậm, chữ z bay lên, đèn xám |
| Cheer | note cuối cùng vừa xong | nhảy cao, vẫy tay, lấp lánh |

- Đèn trên ăng-ten lấy màu của note gấp nhất.
- Túi trước bụng giữ note trên cùng; chạm vào Pip để rút note ra.
- Reduce motion: Pip đứng yên, mood chỉ đổi nét mặt và màu đèn. Ở cỡ icon (Dynamic Island, widget, chip) Pip cũng
  đứng yên.
