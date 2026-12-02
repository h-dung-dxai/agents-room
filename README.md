# Phòng Agent

Theo dõi các session Claude Code trên máy này như một phòng họp: mỗi session là một ô có avatar và trạng thái
(đang làm / cần duyệt / rảnh / offline), việc đang làm, branch, thời gian và các subagent.

Chỉ dùng Python 3 có sẵn, không cần cài thêm gì.

Có 2 chế độ xem (nút ở góc phải):

- **Phòng 2D** (`room.js`): văn phòng pixel nhìn từ trên xuống. Agent vào từ cửa, ngồi bàn gõ phím khi đang làm
  (bong bóng hiện tool và file), giơ tay ✋ khi cần duyệt, khi rảnh thì đi dạo ngẫu nhiên trong pantry (thỉnh thoảng ngồi sofa, đứng quầy cà phê), đi ra cửa khi offline.
  Subagent (áo tím, nhỏ hơn) ngồi quanh bàn tròn của agent cha, hiện icon tool, "✓ Xong" rồi ra pantry nghỉ khi kết thúc;
  khi agent cha offline (hoặc pantry hết chỗ) thì đi ra cửa. Nhân vật tìm đường vòng qua bàn ghế, sofa, đàn piano.
  Mỗi agent chính có 1 bàn tròn cho team (tối đa 12 bàn; chỉ hiện bàn đang có team, xếp cách đều nhau,
  có team vào/ra thì bàn trượt sang chỗ mới), mỗi bàn có 4 chỗ cho subagent;
  thảm và biển dưới bàn mang màu áo của agent chính, biển ghi tên dự án · branch. Thảm nhấp nháy cam khi cần duyệt,
  mờ đi khi rảnh. Agent chính to hơn, ngồi ghế lưng cao, thẻ tên vàng có ★. Click bàn, thảm hoặc biển để xem chi tiết.
- **Danh sách**: lưới thẻ như cũ.

Dải trên cùng hiện giới hạn sử dụng của tài khoản Claude (5 giờ và tuần: % đã dùng, giờ đặt lại, còn bao lâu) và tổng
token các session đang mở. Biển dưới mỗi bàn ghi tên dự án và số token của team (gồm cả subagent); branch nằm trong
tooltip và cửa sổ chi tiết, cửa sổ chi tiết chia token theo input / output / cache ghi / cache đọc và % context.

Tiêu đề tab hiện số agent cần duyệt (`✋ 2 cần duyệt · Phòng Agent`). Nút 🔔 bật thông báo trình duyệt khi một agent
chuyển sang cần duyệt lúc tab đang ở nền.

Nội thất: [Roguelike Indoor pack](https://opengameart.org/content/roguelike-indoor-pack) của Kenney, giấy phép CC0
(`assets/LICENSE-kenney-roguelike-indoor.txt`).

## Chạy

```sh
python3 serve.py          # mở http://127.0.0.1:8765
python3 -m unittest test_hook.py
```

## Cài hooks

Thêm vào `~/.claude/settings.json` (gộp với `hooks` đã có, nếu có):

```json
{
  "hooks": {
    "SessionStart":     [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "PreToolUse":       [{ "matcher": "*", "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "SubagentStart":    [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "SubagentStop":     [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py" }] }]
  },
  "statusLine": { "type": "command", "command": "python3 ~/Workspace/ai_hpc/agent-room/hook.py statusline" }
}
```

Session mở trước khi cài hooks sẽ không hiện; mở session mới. `statusLine` là tuỳ chọn, chỉ cần cho giới hạn sử dụng
(Claude Code chỉ đưa số liệu này cho statusline); nó cũng in một dòng `5h 20% (reset 12:20) · 7d 10% · ctx 26%` dưới ô nhập.
Nếu bạn đã có statusline riêng thì giữ nó và gọi thêm `hook.py statusline` (truyền cùng stdin) từ script của bạn.

## Cách hoạt động

- `hook.py`: mỗi sự kiện hook ghi trạng thái vào `state/<session_id>.json`. Hook luôn thoát với mã 0, nên lỗi của nó không chặn Claude Code.
  Token được cộng từ transcript của session và của từng subagent (`<session>/subagents/agent-*.jsonl`), mỗi lần chỉ đọc phần mới ghi thêm.
- `hook.py statusline`: ghi giới hạn 5 giờ / tuần và % context vào `state/usage/<session_id>.json`.
- `serve.py`: phục vụ `index.html` và `/status` (gộp mọi file trong `state/`; giới hạn sử dụng lấy từ bản statusline mới nhất), chỉ trên `127.0.0.1`.
- `index.html`: đọc `/status` mỗi 2 giây. Click vào một agent để mở chi tiết: việc đang làm, yêu cầu gần nhất, subagent, 50 hoạt động gần nhất.

| Hook | Trạng thái |
|---|---|
| `SessionStart`, `Stop` | Rảnh |
| `UserPromptSubmit`, `PreToolUse` | Đang làm (kèm tool và file/lệnh) |
| `Notification` có chữ "permission" | Cần duyệt (giơ tay) |
| `SessionEnd`, hoặc không có sự kiện trong 30 phút | Offline |
| `SubagentStart` / `SubagentStop` | Subagent xuất hiện / biến mất |

Session offline quá 1 giờ bị ẩn. Xoá `state/` để dọn sạch.
