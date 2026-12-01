# Phòng Agent

Theo dõi các session Claude Code trên máy này như một phòng họp: mỗi session là một ô có avatar và trạng thái
(đang làm / cần duyệt / rảnh / offline), việc đang làm, branch, thời gian và các subagent.

Chỉ dùng Python 3 có sẵn, không cần cài thêm gì.

Có 2 chế độ xem (nút ở góc phải):

- **Phòng 2D** (`room.js`): văn phòng pixel nhìn từ trên xuống. Agent vào từ cửa, ngồi bàn gõ phím khi đang làm
  (bong bóng hiện tool và file), giơ tay ✋ khi cần duyệt, khi rảnh thì đi dạo ngẫu nhiên trong pantry (thỉnh thoảng ngồi sofa, đứng quầy cà phê), đi ra cửa khi offline.
  Subagent (áo tím, nhỏ hơn) ngồi các bàn cạnh agent cha, hiện icon tool, "✓ Xong" rồi ra pantry nghỉ khi kết thúc;
  khi agent cha offline (hoặc pantry hết chỗ) thì đi ra cửa. Nhân vật tìm đường vòng qua bàn ghế, sofa, đàn piano.
  Mỗi agent chính có 1 cụm bàn riêng (tối đa 12 cụm), mỗi cụm có 4 chỗ cho subagent.
- **Danh sách**: lưới thẻ như cũ.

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
  }
}
```

Session mở trước khi cài hooks sẽ không hiện; mở session mới.

## Cách hoạt động

- `hook.py`: mỗi sự kiện hook ghi trạng thái vào `state/<session_id>.json`. Hook luôn thoát với mã 0, nên lỗi của nó không chặn Claude Code.
- `serve.py`: phục vụ `index.html` và `/status` (gộp mọi file trong `state/`), chỉ trên `127.0.0.1`.
- `index.html`: đọc `/status` mỗi 2 giây. Click vào một agent để mở chi tiết: việc đang làm, yêu cầu gần nhất, subagent, 50 hoạt động gần nhất.

| Hook | Trạng thái |
|---|---|
| `SessionStart`, `Stop` | Rảnh |
| `UserPromptSubmit`, `PreToolUse` | Đang làm (kèm tool và file/lệnh) |
| `Notification` có chữ "permission" | Cần duyệt (giơ tay) |
| `SessionEnd`, hoặc không có sự kiện trong 30 phút | Offline |
| `SubagentStart` / `SubagentStop` | Subagent xuất hiện / biến mất |

Session offline quá 1 giờ bị ẩn. Xoá `state/` để dọn sạch.
