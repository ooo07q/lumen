# 出處 Credits

## 3D 角色 3D characters

3D models generated with [Image to 3D AI](https://image-to-3d.ai), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Modified.

`static/avatar/` 裡的模型都改過：

| 檔案 | 改動 |
| --- | --- |
| `guide-rig.glb` | 從整張海報切出角色，拿掉背板、文字、棍子和碎片，身體和燈籠拆成獨立物件，擦掉畫上去的眼睛、臉調暗，加上做動作用的資料 |
| `card-c2-rig.glb`、`card-c3-rig.glb`、`card-c4-rig.glb`、`card-c5-rig.glb`、`card-c6-rig.glb` | 從整張海報切出一張卡片的角色，拿掉背板、文字和碎片，擦掉畫上去的眼睛，加上做動作用的資料 |

## 程式 Code

- [three.js](https://threejs.org) r170（`static/vendor/three/`），MIT License，© 2010–2024 three.js authors。
- [meshoptimizer](https://github.com/zeux/meshoptimizer) 的解碼器（同一資料夾），MIT License，© 2016–2022 Arseny Kapoulkine。
