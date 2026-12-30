# Project:Poluxis

![Project:Poluxis Cover](docs/cover.jpg)

一款基于 Web 的 **第一人称 3D 隧道透视音乐节奏游戏**。

音符从深处向屏幕飞来，玩家在判定面处按节奏点击 / 滑动 / 长按，命中越精准得分越高。内置谱面编辑器与自动化制谱工具，支持鼠标与**多点触控**、自定义图层与故事板演出，也能导入外部谱面 / ZIP 谱面包与音频游玩，并提供面向旧设备与低配浏览器的 ES5 单文件 **Lite 版**。

> **在线试玩**：[https://mclyx.github.io/poluxis/index.html](https://mclyx.github.io/poluxis/index.html)

> 项目完全开源，可自由部署到任意静态托管平台。

---

## 目录

- [怎么玩](#怎么玩)
- [快速开始（本地运行）](#快速开始本地运行)
- [谱面怎么导入](#谱面怎么导入)
- [本地谱面库管理](#本地谱面库管理)
- [如何打包 ZIP 谱面包](#如何打包-zip-谱面包)
- [添加自己的谱面 / 封面 / 音乐（beatmaps）](#添加自己的谱面--封面--音乐beatmaps)
- [扩展内容：图层 / 背景媒体 / 故事板](#扩展内容图层--背景媒体--故事板)
- [搭建在线谱面服务器](#搭建在线谱面服务器)
- [谱面编辑器](#谱面编辑器)
- [多选与批量编辑](#多选与批量编辑)
- [编辑器放置规则（DSL）](#编辑器放置规则dsl)
- [如何部署](#如何部署)
- [作为 PWA 安装 / 离线可用](#作为-pwa-安装--离线可用)
- [自定义皮肤](#自定义皮肤)
- [自定义 UI 与打击音效](#自定义-ui-与打击音效)
- [项目结构（简览）](#项目结构简览)
- [常见问题](#常见问题)

---

## 怎么玩

1. 首次打开游戏可体验**新手引导与音画校准向导**（之后也可在设置中随时重温）；在**选歌界面**挑选内置曲目，或你导入的外部谱面。
2. 选择难度后开始游戏，音符会沿隧道向判定面飞来；可在选歌界面配置 **Mods**（如倍速、镜像、AutoPlay 等）与视觉主题。
3. 在音符到达**判定线**时进行操作：
   - **Tap（点触）**：单击 / 点按对应位置。
   - **Slide（滑条）**：按住并沿轨迹滑动，滑条上的每个节点都要经过判定线。
   - **Touch（连点）**：手指快速划过，沿轨迹生成一串连续音符。
4. 命中越准，评价越高（Perfect / Good / Miss），结算界面会显示得分、准确率与达成徽章。
5. 支持**自动演奏（AutoPlay）**模式，用于试听谱面或挂机演示。

---

## 快速开始（本地运行）

需要本地已安装 **Node.js 18+**。

```bash
# 1. 安装依赖
npm install

# 2. 启动开发服务器（默认 http://localhost:61616 ）
npm run dev

# 3. 构建生产版本到 dist/ 目录
npm run build

# 4. 本地预览构建结果
npm run preview
```

> 游戏运行必需的内置资源（命中音效等）由代码内合成器兜底，开箱即用，无需额外音频文件。

---

## 谱面怎么导入

支持从本地文件导入你自己的谱面与音乐，无需改代码。**在选歌界面点击底部 FAB（悬浮按钮）的「导入」**，即可选择：

- **ZIP 谱面包**：一次导入整张专辑 / 多首歌曲（打包规范见[下文](#如何打包-zip-谱面包)）。
- **散文件**：谱面 JSON + 音频 + 封面，自动整理为一首歌曲。

支持的文件类型：谱面 `.json` / `.chart`，音频 `mp3 / wav / ogg / m4a / aac / flac / webm`，封面 `png / jpg / jpeg / webp / gif / bmp`。导入后曲目会进入**本地谱面库**（详见[本地谱面库管理](#本地谱面库管理)），随后即可游玩。

### 编辑器内导入 / 导出

在谱面编辑器中，左侧「导入导出」面板可以：

- **导入音频** 与 **导入谱面 JSON**；
- **导出 JSON**：把当前正在编辑的谱面下载为 `.json` 文件，方便分享或备份。

### 谱面 JSON 格式（简要）

一个谱面文件是包含 `metadata`、`notes`、`events`（可选） 的 JSON 对象：

```jsonc
{
  "metadata": {
    "title": "曲目名",
    "artist": "作者",
    "difficulty": "Hard Lv.6",   // 名称，可带可选等级 Lv.x
    "bpm": 160,                  // beat 0 处的基础 BPM，必须大于 0
    "offset": 0,                 // 音频偏移（秒），用于校准音画
    "jacket": "cover.png",       // 可选：封面图路径（相对服务器目录 / zip 内路径）
    "noteColor": "#00f0ff",
    "bgScheme": { "gradientStart": "#1e293b", "gradientEnd": "#0b0f17", "accentColor": "#00f0ff" },
    "bpmlist": [ { "beat": 8, "bpm": 180 } ]   // 可选：中途变速点（升序，首点不能在 beat 0）
  },
  "notes": [
    { "type": "tap",    "beat": 4,    "x": 0.5, "y": 0 },
    { "type": "slide",  "beat": 8,    "x": -1,  "y": 0,
      "nodes": [ { "beat": 9, "x": 1, "y": 0 }, { "beat": 10, "x": 0, "y": 0 } ] },
    { "type": "touch",  "beat": 12,   "x": 0.2, "y": 0 }
  ],
  "events": [
    { "eventType": "speed_change",  "beat": 4, "speed": 1.5 },
    { "eventType": "text_display",  "beat": 8, "text": "GO!", "textDuration": 2 }
  ]
}
```

- `beat`：以**拍**为单位的出现时间（不是秒，也不是小节），默认以4分音符为一拍。
- `x`：横向位置，范围约 `-2.4 ~ 2.4`；`slide` 的 `nodes` 为滑条中间节点，每个节点同样有 `beat` / `x` / `y`。
- 事件 `eventType` 支持：`speed_change`（变速，`speed`）、`text_display`（文字，`text` / `textDuration` / `x` / `y` / `fontSize` / `color`）、`note_color_change`（音符变色，`noteColor`）、`bg_change`（背景变色，`gradientStart` / `gradientEnd`）。旧版 `speedEvents` 数组仍兼容导入。
- 编辑器导出的 JSON 已符合上述格式，可直接复用。

> 校验规则：导入时若缺少 `metadata` 或 `bpm` 非法，会提示具体错误。

---

## 本地谱面库管理

所有导入、下载的谱面都保存在浏览器的 **IndexedDB 本地谱面库**中，与内置 / 在线谱面一起在选歌界面展示。展开任一本地曲目卡片，即可通过底部按钮进行管理：

| 按钮 | 功能 |
| --- | --- |
| 编辑 | 修改曲目名、作者、BPM、强调色，增删难度 |
| 编辑谱面 / 新建谱面 | 进入编辑器修改或创建该曲目的谱面 |
| 导入谱面 | 上传一个谱面 JSON 作为新的难度 |
| 更换音频 / 更换封面 | 为该曲目绑定 / 替换音频与封面图 |
| 移动 | 把曲目 / 专辑移动到其他专辑或**库根目录**（根目录支持独立曲目，无需专辑包裹） |
| 删除 | 删除曲目或专辑（其引用的谱面 / 音频 / 封面文件若不再被其它歌曲使用会一并清理） |

其他说明：

- **新建曲目**：选歌界面 FAB → 「新建曲目」。若在根目录创建，则直接生成库根独立曲目；若在某个专辑内，则加入该专辑。
- **新建专辑 / 嵌套专辑**：FAB → 「新建专辑」，支持任意层级的专辑嵌套。
- **ZIP 导入**：FAB → 「导入」选择 `.zip`，会自动解析并加入库根（散文件与 ZIP 走同一个入口）。
- **下载在线谱面**：选歌界面在线来源的卡片上有下载按钮，下载后成为本地曲目（`source: local`），可离线游玩、编辑。
- 同一首歌可以同时存在于多个专辑（共用 id），编辑 / 删除时会优先操作当前所在专辑的副本。

---

## 如何打包 ZIP 谱面包

ZIP 谱面包用于快速分享整张专辑或一套曲目。**两种格式都支持，推荐方式一**：

### 方式一：按文件夹结构打包（无需清单）

一个文件夹 = 一首歌，文件夹名即歌曲标题。整包解压后每个文件夹会自动成为一首歌曲（同名文件夹下的多个谱面文件 = 多个难度）：

```
我的专辑.zip
├── 歌曲A/
│   ├── 1.json            # 难度谱面（任意命名，按 metadata.difficulty 识别难度）
│   ├── 2.json
│   ├── cover.png         # 可选：封面
│   ├── audio.mp3         # 可选：背景音乐（mp3/ogg/wav/m4a/aac/flac/webm）
│   ├── bg.jpg            # 可选：背景图片（见「扩展内容」章节）
│   ├── bga.mp4           # 可选：背景视频（优先级高于图片）
│   └── story.js          # 可选：故事板（完整版 3D 专属）
└── 歌曲B/
    ├── chart.json        # 文件名随意
    └── song.ogg
```

导入规则：每个包含谱面文件（`.json` / `.chart`）的文件夹生成一首歌；难度名取自谱面内 `metadata.difficulty`（如 `"Hard Lv.6"` → 名称 Hard、等级 6），未标注则回退为 `NORMAL`；音频 / 封面缺失时给出警告但照常导入（无音频仍可游玩，播放合成器音）。

### 方式二：带 beatmaps.json 清单打包

压缩包内放一个 `beatmaps.json`（结构见[在线谱面服务器](#搭建在线谱面服务器)），其中 `cover` / `audio` / `chartFile` 等引用写**包内相对路径**，导入时会按路径自动把文件写入本地库。适合精确控制专辑层级、嵌套专辑与排序。

> 限制：单个压缩包上限 600MB；单次最多 200 首歌；空文件夹 / 无谱面文件夹会被跳过并提示。

---

## 添加自己的谱面 / 封面 / 音乐（beatmaps）

除了用「上传」按钮逐个导入，你也可以在项目里维护一个 **`beatmaps/` 内容目录**，把所有专辑、歌曲、音频、封面集中管理，再用脚本一键生成选歌索引。这部分内容**默认不随仓库提交**（已在 `.gitignore` 中忽略），需要你在本地自行创建。

> 仓库里只保留了「游戏核心代码 + 硬编码内置示范谱面」。你自己的谱面、音频、封面属于个人内容，按下面方式自行添加即可，不影响代码更新。

### 1. 创建目录结构

在项目根目录新建 `beatmaps/`，按「专辑 / 歌曲」两级组织：

```
beatmaps/
├── 我的专辑A/                 # 专辑文件夹（名字即专辑标题，空格用下划线 _）
│   ├── cover.jpg             # 可选：专辑封面（jpg）
│   ├── 歌曲一/               # 歌曲文件夹
│   │   ├── 1.json            # 难度谱面（文件名数字 = 难度顺序，见下）
│   │   ├── 2.json
│   │   ├── cover.jpg         # 可选：歌曲封面（优先于专辑封面取色）
│   │   ├── audio.mp3         # 背景音乐（见下命名约定）
│   │   ├── bg.jpg            # 可选：背景图片
│   │   ├── bga.mp4           # 可选：背景视频（优先级高于图片）
│   │   └── story.js          # 可选：故事板（完整版 3D 专属）
│   └── 歌曲二/
│       ├── 1.json
│       └── base.mp3
└── 我的专辑B/
    └── ...
```

**命名约定：**

- **难度文件**：命名为 `1.json`、`2.json`、`3.json`…（从 1 开始的数字）。脚本按数字从小到大映射为难度档位：
  `1→Easy`、`2→Normal`、`3→Hard`、`4→Insane`、`5→Another`。若谱面 `metadata.difficulty` 里写了名字（如 `"Hard Lv.7"`），则以谱面内写的为准。
- **音频文件**：优先识别 `base.mp3` / `audio.mp3` / `song.mp3`；若都不是，会取该目录下的任意 `.mp3`。
- **封面**：专辑级 `cover.jpg` 或歌曲级 `cover.jpg`（推荐 jpg）。脚本会**自动提取封面主色调**作为该专辑 / 歌曲的强调色（`accentColor`）；若没有 `node-vibrant` 或取色失败，则回退到谱面 `metadata.bgScheme.accentColor` 或默认色。
- **背景与故事板**：歌曲目录下的 `bg.jpg` / `bga.mp4` / `story.js` 会被自动扫描并写入索引，详见[扩展内容：图层 / 背景媒体 / 故事板](#扩展内容图层--背景媒体--故事板)。

### 2. 编写 beatmaps.json 索引

如果你按照命名约定来管理谱面目录结构，**不需要手写** `beatmaps.json` —— 运行下面的脚本会根据 `beatmaps/` 目录自动生成 `public/beatmaps/beatmaps.json`：

```bash
node update-beatmaps.mjs
```

脚本会：

1. 扫描 `beatmaps/` 下所有专辑 / 歌曲 / 难度；
2. 自动从封面提取强调色写入 `accentColor`；
3. 生成 `public/beatmaps/beatmaps.json`（原有文件会先备份为带时间戳的 `beatmaps.backup_*.json`）；
4. 在终端打印扫描到的专辑 / 歌曲 / 难度清单，方便核对。

> 若想要封面取色功能，先 `npm install node-vibrant`（可选）。没装也能正常生成索引，只是不会自动取色。

生成的索引结构：

```jsonc
{
  "version": 1,
  "items": [
    {
      "type": "album",
      "id": "我的专辑a",
      "title": "我的专辑A",
      "artist": "Various Artists",
      "cover": "我的专辑A/cover.jpg",
      "accentColor": "#0ea5e9",
      "basePath": "我的专辑A",
      "songs": [
        {
          "type": "song",
          "id": "歌曲一",
          "title": "歌曲一",
          "artist": "Unknown",
          "bpm": 160,
          "cover": "我的专辑A/歌曲一/cover.jpg",
          "accentColor": "#3b82f6",
          "audio": "我的专辑A/歌曲一/audio.mp3",
          "basePath": "我的专辑A/歌曲一",
          "difficulties": [
            { "name": "Easy",   "level": 3, "chartFile": "我的专辑A/歌曲一/1.json" },
            { "name": "Normal", "level": 6, "chartFile": "我的专辑A/歌曲一/2.json" }
          ]
        }
      ]
    }
  ]
}
```

### 3. 让站点加载这些谱面

> **部署者私有内容**：`public/beatmaps/`、`public/sounds/` 属于部署者私有内容，**不会**在构建时进入 `dist`——构建流程会在打包阶段主动剔除它们，改由部署者在其服务器上自行提供（详见[如何部署](#如何部署)）。游戏内置的示范曲目（`src/data/builtin/` 下的 `.lc1` / `.lms1`）与 NeonSynth 合成器音效始终可玩，不受此影响。

`public/beatmaps/` 的本地索引会被选歌界面读取以列出专辑与歌曲；构建后需由部署者把谱面放到其服务器对应路径（`/beatmaps`，或「在线谱面服务器」）。命中音效**内置 WebAudio 合成，不再请求 `/sounds`**（皮肤包也可以自带打击音，见[自定义 UI 与打击音效](#自定义-ui-与打击音效)）。

```bash
node update-beatmaps.mjs   # 生成 / 更新索引（本地用，供 dev server 或部署者取用）
npm run build              # 构建（谱面 / 音效不进 dist，由部署者提供）
npm run preview            # 本地预览（未带私有内容时仅显示内置示范谱面）
```

> 注意：因为 `beatmaps/` 与 `public/beatmaps/` 都默认被 `.gitignore` 忽略，它们**不会上传到远程仓库**。请自行备份这些个人内容，或在自己的私有仓库 / 网盘里管理。

---

## 扩展内容：图层 / 背景媒体 / 故事板

这三样都是**可选增强**：一个都不给也能正常游玩，给了才有对应的演出。它们都与歌曲 / 谱面一起走（不写死在代码里），因此可以直接打包分享、离线游玩。

> 想一次性全部关掉：**设置 → 游戏 → 禁用附加内容**。勾选后 `bg.jpg` / `bga.mp4` / `story.js` 一律不加载，画面退回内置的渐变背景 —— 低配设备或只想专心读谱时用它省内存。取消勾选即时生效，不必重开曲目。

### 图层（Layer）

图层是**谱面级**的组织方式（`ChartData.layers`），用来让一批音符共享运动与外观。它构成一棵**树**：没有 `parentId` 的即为根图层，音符用 `layerId` 归属某个图层。

同一图层内的音符共享三条通道，子图层的有效值 = 自身与所有祖先的合成，**三条通道的合成规则各不相同**：

| 通道 | 合成规则 | 缺省 |
|---|---|---|
| 坐标偏移 `offsetX/Y` | **相加**：`自身 + Σ 祖先` | 0 |
| 流速 `speedMul` | **相乘**：`自身 × Π 祖先` | 1 |
| 音符色 `noteColor` | **就近继承**：自身 → 最近祖先 → `metadata.noteColor` | 继承 |

要点：

- **向后兼容**：音符省略 `layerId` 即属于默认根图层，所以旧谱面完全不用改。只有显式写了 `layers` 字段时，才需要把 `metadata.schemaVersion` 标为 `'v2'`。
- **背景色不属于图层**：`bg_change` 写在任何图层上都全局生效。
- 编辑器侧边栏「**图层**」区可以增删根 / 子图层、重命名，以及把选中音符移动到指定图层。

```jsonc
{
  "metadata": { "schemaVersion": "v2", "title": "…", "bpm": 160 },
  "layers": [
    { "id": "main", "speedMul": 1 },
    { "id": "drift", "parentId": "main", "speedMul": 1.2, "offsetX": 0.6 }
  ],
  "notes": [
    { "beat": 4, "x": 0, "y": 0, "type": "tap" },            // 默认根图层
    { "beat": 4, "x": -1, "y": 0, "type": "tap", "layerId": "drift" }
  ]
}
```

### 背景图 / 背景视频

放在**歌曲目录**下按约定命名即可，无需改谱面：

| 文件 | 作用 |
|---|---|
| `bg.jpg` | 背景图片（Lite 版只支持图片） |
| `bga.mp4` | 背景视频（完整版；优先级高于图片） |

- 随**歌曲**走而不是随谱面走 —— 同一首歌的所有难度共用，方便打包分享。
- 渲染优先级：**视频 > 图片 > 内置渐变**；媒体层按 `cover` 方式铺满画面叠在渐变之上。
- 想改文件名或路径，在歌曲目录的 `info.json` 里用 `bgImage` / `bgVideo` 覆盖（相对歌曲目录）。
- `node update-beatmaps.mjs` 会自动扫描到这两个文件并写入索引；也可以手动在 `beatmaps.json` 的歌曲条目里加 `bgImage` / `bgVideo`。
- 编辑器「导入与导出」区可以把这两个文件直接挂载到当前歌曲，并立即预览效果。

### 故事板（story.js）

歌曲目录下放置 `story.js`（ES Module），即可在游戏画面上叠加一套自己的演出 —— 也就是所谓的 **MV / 背景动画**。

- **纯表现层**：只读游戏实时数据来驱动自身演出，**绝不回写**，不影响判定与计分。
- **仅完整版 3D 渲染器**挂载：2D / Lite 版与「Lite」画质预设都不挂。缺少 `create()` 或加载失败会静默降级为「无故事板」，不影响游玩。
- 菜单态不挂载；离开即卸载，并主动释放 WebGL 上下文，避免反复进出把上下文耗尽。
- 编辑器里挂载的故事板会**实时预览**，拖动进度条时演出跟着走（`storyUrl` 置空即卸载）。

最小骨架：

```js
export default {
  create(api) {
    const ov = api.mount('overlay');        // 'bg'（音符后）/ 'overlay'（音符上、HUD 下）
    // 自建 canvas / renderer 挂到 ov 上；three 用 api.three（与游戏同一实例，别再打包一份）
    const el = document.createElement('div');
    ov.appendChild(el);
    return {
      update(t, snapshot) {                  // t = 歌曲绝对秒
        el.style.opacity = String(0.5 + 0.5 * Math.sin(t));
      },
      setSize(w, h) {},                      // 可选
      dispose() {},                          // 可选：重开局 / 切歌 / 卸载时调用
    };
  },
};
```

常用的 `api` 能力（完整契约见 `src/types/storyboard.ts`）：

- `api.three` —— three.js 命名空间，**与游戏同一模块实例**；故事板自建 renderer，互不干扰。建议把 `three` 设为 external 构建，运行时从这里取。
- `api.chart` / `api.beatAt(t)` / `api.timeAtBeat(beat)` —— 谱面元数据与拍↔秒换算。**不要硬编码 BPM**，变速谱会全错。
- `api.notes(fromSec, toSec)` —— 整谱音符切片（开局缓存，不进热路径），用来让演出与谱面「共舞」。
- `api.toScreen(x, y)` / `api.safeZone(margin)` —— 判定面坐标 → 画布像素；中央判定区留给音符与打击特效，发光元素请排在其外。
- `api.audio.levels()` —— 实时频谱（⚠️ 非 seek 安全，仅用于非关键调制）。
- `api.audio.setMasterEffect({ gain, lowpassHz, highpassHz, q })` —— **主输出总效果（写入侧）**：音乐 / 音效 / 打击音统一走这条链，可压低音量做低通（"隔着介质听"）。每帧调用安全（宿主内部脏检查 + 平滑，不会产生 zipper noise）。重开局 / 切歌 / 卸载时宿主自动复位。
- `api.onJudge` / `api.onSeek` / `api.onPlayState` / `api.onEnd` —— 事件订阅，均返回退订函数。
- `api.game.style({ opacity, filter, transform })` / `api.hud.style(...)` —— 受限地调整**游戏画布**与 **HUD** 的视觉（同一套白名单三个键）。故事板层恒在 HUD 之下（z-5 vs z-10），想把 HUD 一起卷进画面效果只能走 `api.hud`。
- `api.input` —— 指针观测与判定拦截：`pointers`（判定面坐标 + 画布像素，每帧原地刷新）、`setPointerFilter(fn)`（返回 false = 该指针不参与任何判定，多个拦截器 AND，回调异常按放行处理）、`releasePointerBindings(id)`（解除该指针在所有 slide 上的绑定 = "立即脱手"）。仅 3D 渲染器有数据。
- `api.assets.json(path)` / `.fetch(path)` / `.url(path)` —— **歌曲目录相对资源**。故事板在 zip / 本地库场景是以 `blob:` URL 加载的，内部 `fetch('./x.json')` 必然失败，所以相对路径由宿主按歌曲 basePath 解析（在线与本地目录谱面行为一致；zip 导入的歌曲不收录约定外文件，会明确 reject，故事板应自行降级）。
- `api.scene` —— **游戏画面快照**。宿主每次 `update` 之前把游戏画布按 `scale`（默认 1/6）缩放复制到一张 2D 画布，故事板可 `texImage2D(..., canvas)` 当纹理用。用途：让"域内透出被位移 + 块量化的背景"这类效果**限定在域内**（CSS `filter` 只能作用于整个元素，做不到）。`scene.enabled = false` 即完全零开销。
- `api.chartData` —— 原始谱面只读引用。⚠️ **不要依赖它承载自定义数据**：`shared/chartSchema` 会逐字段重建 metadata 与顶层结构，未声明的自定义键会被剥离；给故事板传数据请走 `api.assets`。

`api.snapshot` 是**同一对象每帧原地刷新**，读到的永远是最新值，不要持有旧引用。

> 仓库内自带一份极简故事板示例：[examples/story-demo.js](examples/story-demo.js)，展示了挂载层、节拍响应与资源清理的基本写法。

---

## 搭建在线谱面服务器

除了导入到本地，你也可以把谱面放在任意 HTTP 服务器上，让游戏作为**在线来源**加载（可多人共享、无需各自导入）。游戏会同时展示「内置 + 在线 + 本地」三类谱面。

### 服务器目录结构

一个「在线谱面服务器」就是一个托管着 `beatmaps.json` 索引的目录。游戏会依次尝试请求：

1. `<服务器地址>/beatmaps.json`
2. `<服务器地址>/manifest.json`
3. 直接把服务器地址当作索引 URL（全路径清单）

索引内容为「专辑 / 歌曲 / 难度」的树形结构，所有 `cover` / `audio` / `chartFile` 引用都写成**相对该目录的路径**：

```jsonc
{
  "version": 1,
  "items": [
    {
      "type": "album",
      "id": "album-a",
      "title": "我的专辑",
      "cover": "album-a/cover.jpg",        // 相对服务器目录
      "accentColor": "#0ea5e9",
      "songs": [
        {
          "type": "song",
          "id": "song-1",
          "title": "歌曲一",
          "artist": "作者",
          "bpm": 160,
          "cover": "album-a/song-1/cover.jpg",
          "audio": "album-a/song-1/audio.mp3",
          "difficulties": [
            { "name": "Hard", "level": 6, "chartFile": "album-a/song-1/hard.json", "noteCount": 800 }
          ]
        }
      ]
    }
  ]
}
```

- `items` 可以是专辑 / 歌曲的混合列表，`album` 支持任意嵌套。
- `difficulties[].level` 为可选：不写则不显示难度等级。
- 结构不规则（缺字段 / 损坏）时会被安全规整，绝不导致崩溃。

### 快速搭建示例

**方案 A：静态托管（最简单）** — 把上述 `beatmaps.json` 与对应文件放到任意静态服务器（Nginx、GitHub Pages、对象存储等）的某个目录下，目录 URL 就是服务器地址。

**方案 B：复用本仓库脚本** — 在项目根目录维护 `beatmaps/` 内容目录（结构见上一节），运行：

```bash
node update-beatmaps.mjs   # 生成 public/beatmaps/beatmaps.json
npm run build && npm run preview
```

部署后 `https://你的域名/beatmaps` 即成为一台在线谱面服务器（这也是游戏内置的「本机服务器」默认指向）。

### 在游戏里添加服务器

设置 → **网络**，可添加 / 编辑 / 删除服务器：

- **标签**：显示名称。
- **地址（baseUrl）**：上述目录的 URL，游戏会自动追加 `/beatmaps.json` / `/manifest.json` 探测。
- 内置的「本机服务器」固定指向当前部署站点的 `/beatmaps`，不可删除，但可切换到其它服务器。

> 提示：服务器地址可以是 `https://` 或 `http://`。**在线来源的曲目可一键「下载」为本地曲目**，之后离线也能玩。若服务器跨域，请确保服务器返回正确的 CORS 响应头。

---

## 谱面编辑器

点击选歌界面的 **编辑器** 进入。编辑器分两种视图，可在顶部「视图」栏切换：

- **3D 视图**：立体轨道下落，贴近实际游玩手感。
- **2D 视图**：平面铺开的编辑网格，便于精细摆放，可调「竖线数」与「横线间距」。

### 快速制谱（手势识别）

在 3D 视图下选择 **快速制谱** 工具，直接用鼠标 / 手指在屏幕上操作即可，**全程不会弹出编辑框、不会选中已有音符**：

| 操作 | 结果 |
| --- | --- |
| 轻点一下马上松开 | 放下一个 **Tap** |
| 按住约 1 拍且基本不动 | 自动识别为 **Slide**，从按下位置起每过 1 拍生成一个节点，并跟随手指轨迹 |
| 按住后快速划动 | 自动识别为 **Touch**，沿手指划过的轨迹按吸附间隔生成一串音符 |

- **Slide / Touch 的判定只看「按下后第一拍」的位移**：第一拍内手指基本没动 → Slide；第一拍内划开 → Touch，之后不再更改。
- 所有音符都会按当前**吸附网格**（如 1/4 拍）摆放，可在编辑器里调整吸附精度（最小 1/16 拍）。
- 支持**多点触控**：多根手指可同时各自制谱。

### 自动化辅助与调参工具

- **自动 BPM 检测**：导入音频后可自动分析节拍与 BPM（Web Worker 后台计算，不阻塞编辑界面）。
- **自动生谱（Brainwave）**：根据音频能量与节拍特征自动生成参考谱面，适合快速起稿或配合测试。
- **实时可视化调参**：游玩测试时可打开可视化调参侧栏，实时调整流速、偏移、渲染距离与皮肤参数。

### 其他编辑操作

- 滚轮 / 触屏上下滑动：在谱面中前后拖动播放头。
- 拖拽已有音符：移动其时间 / 位置（保留原始 y 值）。
- 空白处拖拽：仅滚动播放头，不会放置音符。
- 放置音符后按住不放：上下拖动可调整该音符的 Y 值（需拖出一定距离，步进 0.1；向上为增大，向下为减小）。
- **时间平面选择模式**：在「视图」面板勾选后，放置工具需先在视口选择未来时间平面再放置；若希望每放置一个音符都重新选择时间，可再勾选「每次放置后重选时间」。

### 额外功能与快捷键

「额外功能」面板（仅编辑器本地设置，不写入谱面）提供：

- **打击音**：编辑器预览播放时，音符经过判定面播放对应的打击音。
- **节拍线**：3D 视图显示节拍平面线框，可调透明度与粗细（与「视图」面板里的节拍辅助线共用开关）。
- **放置网格**：放置/拖动音符时在判定面显示白色网格并高亮十字线，可调透明度、X/Y 方向分割数；放置与拖动音符会吸附到该网格。

编辑器快捷键：

- **空格**：播放 / 暂停编辑器预览。
- **Delete / Backspace**：删除当前选中的音符（按所选单位处理，支持链式子节点）。
- **Ctrl+S**：保存当前谱面到本地（输入框内同样生效）。

---

## 多选与批量编辑

「选择 / 移动」工具支持一次选中多个音符，进行批量移动与批量编辑。

### 进入多选模式

- **双击「选择 / 移动」工具图标**：选中框由青色变为金色，文字变为「多选 / 移动」；再次双击切回单选。
- **双击 R 键**：在多选 / 单选模式之间切换。
- **按住 Ctrl（电脑端）**：任意工具下临时进入多选，松手恢复原工具；若已在多选模式，按住 Ctrl 则临时回到单选。

### 多选模式下的操作

- **单击音符**：选中；再次单击同一音符：取消选中。可以依次点选多个音符。
- **2D 视图框选**：在音符画布内按住并拖动，会拖出一个选框，框住的所有音符（含链式音符的子节点）被选中。在画布外的空白处拖动仍为滚动播放头。
  - 框选方式可在「批量编辑」弹窗中调整：**正常**（重新选中框内音符）、**叠加**（把框内音符加入已有选中）、**减去**（从已选中中移除框内音符）、**交叉**（框内音符在选中 / 未选中间翻转）。
- **批量移动**：拖拽任意一个已选中的音符，所有选中音符会同步同幅度移动（X 限制 ±2.4、Y 限制 ±1.5）。
- **子节点可独立选中**：链式音符（Slide / Touch）的子节点被视为独立音符，点击只选中该子节点，拖动也只会移动它，而不会带动整条链。

### 批量编辑弹窗

选中音符后，原「音符链编辑」弹窗会变为「**批量编辑**」弹窗（多选模式下选中 1 个也会显示）。其中提供：

| 按钮 / 功能 | 作用 |
| --- | --- |
| **克隆** | 把选中的音符复制一份到当前播放头位置（以最早选中的音符为 0 时刻），原选中保持 |
| **删除** | 删除选中的音符（需二次确认） |
| **功能下拉 + 执行** | 执行下方某一项批量功能 |

**批量功能**（在功能下拉中选择，点击「执行」生效）：

| 功能 | 作用 |
| --- | --- |
| ToTap / ToTouch / ToSlide | 把选中的音符转换为指定类型。只改动选中的节点：链中未被选中的部分会按连续段自动重连成新链，被断开处产生的新链头继承原链头的外观参数 |
| MkChain（连成链） | 把选中的音符按时间顺序桥接成一条链；被绕过的节点会断开成独立音符 |
| SplitChain（拆散链） | 断开选中相邻节点之间的连接。需选中至少两个相连的相邻节点才生效；整条链全部选中则全部拆散为独立音符 |
| Fill（线性 / Sine-in / Sine-out / Sine-in&out） | 在相邻选中音符之间，按当前吸附间隔插入过渡音符；坐标按所选缓动方式插值 |
| FlipX / FlipY | 把选中音符的 X / Y 坐标取反（只影响选中的节点） |
| UseRule | 对每个选中音符应用「放置规则」面板中的脚本 |

### 区间操作

原「批量选择与操作」面板更名为「**区间操作**」，除原有的区间批量操作外，新增两个按钮：

- **全部选中**：把区间内所有音符一次性选中。
- **应用放置规则**：对区间内所有音符应用「放置规则」脚本（子节点同样生效）。

---

## 编辑器放置规则（DSL）

编辑器的「**放置规则**」面板允许你用一段小脚本，在**放置新音符时自动改写**音符属性（例如自动配色、自动方向等）。规则只对新放置的音符生效，之后手动改动不受影响；规则仅存于本地浏览器（localStorage），不会写入谱面 JSON。

### 语法

每行一条规则，从上往下依次执行：

```
<条件表达式> : <赋值1>, <赋值2>, ...
```

条件为真时，依序执行冒号后的赋值（用逗号分隔）。支持注释（`//` 或 `#` 开头）与空行。

**可用的音符属性**（可读可写）：`beat`、`x`、`y`、`type`（`tap` / `touch` / `slide`）、`color`、`angle`、`easing`。

**运算符**（类 JS 优先级）：`||` `&&` `==` `!=` `<` `>` `<=` `>=` `+` `-` `*` `/` `%` `!` `-`（负号）、括号，以及字符串字面量 `"..."` / `'...'`。

**内置函数**：`abs`、`sign`、`floor`、`ceil`、`round`、`sqrt`、`fract`（取小数部分 → [0,1)）、`near(a,b,tol?)`（带容差相等，默认 `1e-6`，用于浮点吸附比较）、`min`、`max`、`clamp(x,lo,hi)`。

### 示例

```
# 奇数拍上自动标红
beat % 2 == 1 : color = "#ff0000"

# 半拍对齐时给 1/2 拍位置的音符调角度
beat % 0.5 == 0 : angle = 45

# 按坐标旋转左下区域的音符
x < 0 && y < 0 : angle = -(x + y) * 23

# 按放置位置着色
x < -1.5 : color = "#00ff88"
y > 1 : color = "#ff8800"
```

面板下方会实时显示**按行号的语法 / 语义错误**（如未知属性、未知函数），有错的行在放置时会被静默跳过，不会中断制谱。

---

## 如何部署

该项目是纯前端项目，构建产物为静态文件，几乎可托管到任何地方。

### 1. 构建

```bash
npm run build     # 产物输出到 dist/
```

### 2. 静态托管（推荐）

把 `dist/` 目录整体上传到任意静态服务器即可：

- **Nginx / OpenResty / Apache**：将 `dist/` 作为网站根目录。
- **GitHub Pages / Vercel / Netlify / Cloudflare Pages / 对象存储**：直接关联仓库或拖拽上传 `dist/`。

> **部署者私有内容不在 `dist` 内**：谱面（`beatmaps/`）与旧版音效目录（`sounds/`）属于部署者私有内容，构建时**不会**随 `dist` 分发（构建流程会主动剔除）。请由部署者自行提供谱面：
> - 放到部署站点的 `/beatmaps` 路径下（游戏内置「本机服务器」默认指向站点根 `/beatmaps`）；或
> - 在「设置 → 网络」中添加一台「在线谱面服务器」指向你的谱面目录 URL。
> 未提供时，游戏会自动回退到内置示范谱面与合成器音效，保证始终可玩。命中音效**内置 WebAudio 合成，不再请求 `/sounds`**；想自定义请用皮肤包自带的打击音。

> 默认 `base` 为相对路径 `./`，放在域名根目录或子目录都能正常加载。若部署到子目录（如 `https://域名/poly/`），把 `vite.config.ts` 里的 `base` 改为 `'/poly/'` 再重新构建即可。

### 3. 打包安卓 App（Capacitor）

使用 Capacitor，可将同一套 Web 代码打包成安卓应用：

```bash
npm run build
npx cap sync android      # 把 dist/ 同步进安卓工程
npx cap open android      # 用 Android Studio 打开并构建 / 运行
```

### 4. Lite 版与构建

项目内置 **Lite 版**（精简 / 兼容回退逻辑），用于低性能设备、部分旧版浏览器，或网络受限场景。当主资源（如外部谱面、音频）加载失败时，游戏会自动回退到代码内**硬编码的内置示范谱面**与**合成器音效**，保证始终可玩。

Lite 版是一个**单文件 HTML**（JS + CSS 全部内联），不依赖打包框架，可直接部署到任意静态托管。

#### 构建命令

```bash
# 构建 Lite 版单文件，输出到 public/lite/index.html（默认压缩，约 80 KB）
npm run build:lite

# 调试用：跳过压缩，生成更易读的产物（约 141 KB，便于在浏览器 DevTools 里排查）
LITE_MINIFY=false npm run build:lite

# 逆向拆分：把已有的 public/lite/index.html 还原为模块化源（见下「源码结构」）
npm run split:lite
```

- 产物 `public/lite/index.html` 随常规 `npm run build` / `npm run preview` 一并进入 `dist/lite/`，在站点 `/lite/` 路径下即可访问（同样是相对 `base`，支持子目录部署）。
- PWA 的 `registerSW.js` / `manifest.webmanifest` 会以相对路径（`../...`）引用根目录版本，在 `/lite/` 下正确指向 `/`。

#### 构建流程（`scripts/build-lite.mjs`）

1. 把 `src/lite/components/*.js` 按**文件名数字顺序**拼接成一个共享作用域的 IIFE（原函数声明与 `var` 全部落在同一闭包，组件间可互相引用）；
2. 用 esbuild 把整段 IIFE 转译到 **ES5**（并默认压缩），保证兼容旧浏览器；
3. 把转译后的 JS 与 `src/lite/styles/{base.css,ie9.css}`（IE9 兼容块）内联进 HTML 模板 `src/lite/index.template.html` 的占位符，写出 `public/lite/index.html`。

#### 源码结构（模块化拆分）

Lite 版的“模块化源”位于 `src/lite/`，由 `build:lite` 拼接回单文件：

```
src/lite/
├── components/            # 各 *.js 按数字顺序拼接（共享同一 IIFE 作用域）
│   ├── 00-prelude.js       # polyfill / 头部
│   ├── 01-i18n.js          # 文案
│   ├── 02-polyfills.js
│   ├── 03-constants.js     # 常量
│   ├── 04-chart.js         # 谱面解析（现委托给共享核心）
│   ├── 05-colors.js        # 颜色工具
│   ├── 06-theme.js         # 主题
│   ├── 07-audio.js         # LiteAudio（合成器音效）
│   ├── 08-renderer.js      # 渲染
│   ├── 09-engine.js        # 游戏循环 / 判定
│   ├── 10-ui.js            # 界面与选歌逻辑
│   └── 11-init.js          # 启动
├── styles/
│   ├── base.css            # 主样式
│   └── ie9.css             # IE9 兼容样式
└── index.template.html     # 含 <!--LITE_BASE_CSS--> / <!--LITE_IE9_CSS--> / <!--LITE_APP_JS--> 占位符
```

> `npm run split:lite` 会把一个现有的 `public/lite/index.html` 按段标记逆向拆回上面的 `components/*.js` + `styles/*.css` + `index.template.html`。这常用于“修改已交付的单文件产物”后，把改动落回可维护的模块化源。

#### 与常规版共享核心

谱面解析、校验、图层树、玩法常量、缓动、判定与输入时间线等逻辑来自 `src/shared/`（`gameplaySpec.ts`、`chartSchema.ts`、`layers.ts`、`beatTime.ts`、`easing.ts` 等）。构建时这些 `.ts` 被转译（剥离 `export` 关键字）后**前置拼进 IIFE**，因此改任意共享文件都会**同时影响常规版与 Lite 版**，确保两套逻辑一致。

---

## 作为 PWA 安装 / 离线可用

项目已通过 `vite-plugin-pwa` 接入 Progressive Web App：**构建后自动生成 `manifest.webmanifest` 与 Service Worker（`sw.js`），全版本与 Lite 版均可「添加到主屏幕」并离线打开。**

### 构建后你会看到

```
dist/
├── manifest.webmanifest   # PWA 清单（名称、图标、主题色、start_url）
├── sw.js                  # Service Worker（由 workbox 生成）
├── registerSW.js          # SW 注册脚本（已自动注入到 index.html 与 lite/index.html）
├── icons/                 # PWA 图标（icon.svg / icon-maskable.svg）
└── ...
```

### 部署注意

1. **必须用 HTTPS（或 localhost）**：PWA 仅在安全上下文下生效，否则「安装」按钮不会出现。
2. **根目录部署**：默认 `base: './'`，`start_url` / `scope` 均为相对路径，直接把 `dist/` 挂到站点根即可，无需额外配置。
3. **子目录部署**（如 `https://域名/poluxis/`）：只需把 `vite.config.ts` 的 `base` 改成 `'/poluxis/'`，其余 PWA 配置（manifest 路径、SW 注册路径、scope）都会被插件按 `base` 自动处理，**无需逐处手动加前缀**。Lite 版的 manifest / SW 引用已使用相对路径（`../manifest.webmanifest`、`../registerSW.js`），在 `/poluxis/lite/` 下会正确指向 `/poluxis/`。
4. **服务器需正确返回 `sw.js` / `manifest.webmanifest`**（MIME：`application/manifest+json`、`text/javascript`），且对这两个文件不要强缓存（便于更新）。

### 缓存策略

- **应用外壳**（JS / CSS / HTML / 字体 / 图标）走 workbox **预缓存**，离线可打开。
- **谱面 `beatmaps/`** 为可选外部内容且体积可能较大，走 **运行时缓存**（`CacheFirst`，最多保留 200 / 50 条，30 天），不会一次性塞进预缓存。命中音效**内置 WebAudio 合成，不再请求 `/sounds`**（皮肤包的打击音随皮肤资源存于 IndexedDB）。

### 替换为你自己的图标

当前 `public/icons/` 下是占位 SVG（`icon.svg` 标准图标、`icon-maskable.svg` 带安全边距的满版图标，用于不同设备的遮罩裁剪）。正式发布前建议替换为你的设计：

- 想用 PNG：在 `public/icons/` 放 `icon-192.png` / `icon-512.png` / `icon-512-maskable.png`，并在 `vite.config.ts` 的 `manifest.icons` 里把 `src` / `type: 'image/png'` / `sizes` 改对应值即可（SVG 在部分旧安卓上支持有限，PNG 兼容性最好）。

---

## 自定义皮肤

游戏支持用 **ZIP 皮肤包**替换音符外观（Tap / Touch / Slide 的音符本体与投影引导）与打击音。可同时启用多个皮肤包，逐槽位按优先级回退；兜底一层是内置默认外观（纯色描边，可微调内框 / 外框 / 判定框粗细）与内置合成打击音。导入、启用与排序入口在 **设置 → 皮肤**。

### 皮肤包结构

一个皮肤包是 `.zip` 压缩包，内含一份 `skin.json` 清单 + 若干图片（可再加打击音）：

```
我的皮肤.zip
├── skin.json
├── tap.png          # 音符本体贴图（可选）
├── touch.png        # （可选）
├── slide.png        # （可选）
├── projTap.png      # 投影引导贴图（可选，按类型）
├── preview.jpg      # 设置界面展示用预览图（可选）
├── tap.mp3          # 打击音（可选，格式 mp3/ogg/m4a/wav）
└── ...
```

`skin.json` 格式（`maps` 与 `sounds` 都可省略，但不能同时为空）：

```jsonc
{
  "name": "我的皮肤",           // 必填
  "author": "作者",             // 可选
  "preview": "preview.jpg",     // 可选：zip 内相对路径
  "maps": {
    "tap": "tap.png",           // 可选：音符本体贴图
    "touch": "touch.png",
    "slide": "slide.png",
    "projTap": "projTap.png",   // 可选：按音符类型的投影引导
    "projTouch": "projTouch.png",
    "projSlide": "projSlide.png",
    "projection": "guide.png"   // 旧版共享投影引导（无 per-type 时兜底）
  },
  "sounds": {
    "tap": "tap.mp3",           // 可选：自带打击音
    "touch": "touch.ogg",
    "slide": "slide.wav"
  }
}
```

- `maps` 可用键：`tap` / `touch` / `slide`（音符本体）、`projTap` / `projTouch` / `projSlide`（按类型的投影引导）、`projection`（旧版共享投影引导）。只写 `sounds` 的纯音效包同样合法（如只替换打击音）。
- `sounds` 可用键：`tap` / `touch` / `slide`，文件支持 `mp3 / ogg / m4a / wav`。

### 制作要点

- **图片必须是灰度 + 透明通道（alpha）**。运行时用音符的判定色给贴图着色（`颜色 × 贴图`），所以贴图本身的彩色会被忽略——用白色图形配 alpha 描边 / 填充最合适。
- 支持 `png / jpg / jpeg / webp / gif / bmp / svg`（SVG 会被栅格化后再着色）。
- `skin.json` 里引用的每个文件都必须存在于压缩包内，且文件路径与 `maps` / `sounds` / `preview` 里的相对路径一致；缺失会导入失败并提示缺哪个文件。
- 至少要有 `name`，以及 `maps`（贴图）或 `sounds`（打击音）中的**任意一项**，否则导入报错。
- 预览图 `preview` 也必须是包内文件，选填。

### 多皮肤与优先级

设置 → 皮肤里**可以同时启用多个皮肤包**（列表自上而下优先级递减，拖动把手或上下按钮排序）：

- 逐**槽位**回退：某个包缺少 `tap` 贴图 / `tap` 打击音，就由后面第一个提供该槽位的包补上。
- 打击音还多一层「能解码才算数」：同一槽位按优先级依次尝试，第一个成功解码的生效。
- **默认皮肤自定义是最低一层**：所有已启用包都缺少某槽位时，才会用到默认外观（内框 / 外框 / 判定框粗细）与内置合成打击音。

导入后会自动启用并置于最高优先级，之后可停用、拖动排序或用上移/下移按钮调整；删除皮肤会级联删除其引用的图片与音频。任一贴图缺失 / 加载失败时，对应音符类型自动回退到下一层，不影响游玩。

Lite 版行为不同：设置 → 关于里只有一个导入按钮，皮肤只在本次会话内生效。每次导入按**槽位**覆盖当前皮肤，未提供的槽位保持不变，刷新后恢复默认。

---

## 自定义 UI 与打击音效

命中音效（tap / touch / slide）与 UI 点击音效**内置 WebAudio 合成**，开箱即用、无需任何音频文件；运行时**不再请求 `/sounds`**（`public/sounds/` 已不再是音效来源）。

想要自定义打击音，用**皮肤包**提供即可：

- 在 `skin.json` 的 `sounds` 字段声明包内音频文件（`tap` / `touch` / `slide`，格式 mp3 / ogg / m4a / wav）。
- 导入皮肤并启用后，该音效**优先于内置合成音**播放。
- 多个皮肤同时启用时，逐槽位按皮肤优先级尝试，**第一个能成功解码**的生效（解码失败/文件缺失继续试下一个）。
- 某个槽位没有任何可用皮肤音效时，自动回退内置合成音，游戏不会静音。
- UI 点击音始终是内置的 1240Hz + 1860Hz 短 plink，不接受皮肤覆盖。

### 关于 UI 视觉风格

界面视觉（玻璃拟态、配色、字体 Orbitron 等）由 `src/index.css` 的 CSS 变量与 Tailwind 类定义。想微调主题色、模糊度、文字层级，优先改 `src/index.css` 顶部的 `--glass-*`、`--text-*` 等变量；想调整选歌界面标题、卡片样式，改 `src/components/SongSelect.tsx`。这些属于代码层自定义，改动后重新 `npm run build` 即可。

---

## 项目结构（简览）

```
.
├── index.html              # 应用入口
├── vite.config.ts          # 构建 / 部署配置（base、端口等）
├── capacitor.config.ts     # 安卓打包配置
├── src/
│   ├── App.tsx             # 顶层路由与状态
│   ├── components/
│   │   ├── GameCanvas.tsx      # 3D 游戏 / 快速制谱渲染
│   │   ├── GameCanvas2D.tsx    # 2D 降级游戏渲染
│   │   ├── Editor2DCanvas.tsx  # 2D 编辑器画布
│   │   ├── StoryboardHost.tsx  # 故事板沙盒宿主
│   │   ├── VisualChartEditor.tsx # 编辑器 UI、批量编辑与手势
│   │   ├── SongSelect.tsx      # 选歌界面与 3D 动态封面
│   │   ├── ModsMenu.tsx        # Mods 玩法面板
│   │   ├── SettingsModal.tsx   # 设置（质量 / 皮肤 / 存储 / 网络 / 语言 / 关于）
│   │   ├── SkinManager.tsx     # 皮肤导入 / 多选启用 / 拖动排序 / 删除
│   │   ├── NetworkSettings.tsx # 在线谱面服务器管理
│   │   ├── filemgr/            # 文件管理器（本地库 / ZIP 导入 / 服务器）
│   │   └── ...
│   ├── data/
│   │   ├── builtin/            # 内置示范曲目（.lc1 谱面 + .lms1 合成乐谱）
│   │   ├── libraryStore.ts     # 本地谱面库（IndexedDB）读写 / 增删改 / 移动
│   │   ├── zipImport.ts        # ZIP / 散文件谱面导入（fflate 解压）
│   │   ├── zipExport.ts        # ZIP 谱面包导出
│   │   ├── onlineServers.ts    # 在线谱面服务器列表与切换
│   │   ├── skinStore.ts        # 皮肤 ZIP 导入 / 贴图与打击音预加载
│   │   ├── storageManager.ts   # 存储配额与缓存清理
│   │   └── beatmapLoader.ts    # 清单装配（内置+在线+本地）与谱面加载
│   ├── tutorial/               # 新手引导、音画校准向导与教学关卡
│   ├── utils/
│   │   ├── chartParser.ts      # 谱面 JSON / lc1 解析、校验与导出
│   │   └── editorRules.ts      # 编辑器“放置规则”DSL 解释器
│   ├── lite/               # Lite 版模块化源（build:lite 拼成单文件 HTML，见上文「Lite 版与构建」）
│   │   ├── components/*.js   # 按数字顺序拼接的共享作用域 IIFE
│   │   ├── styles/          # base.css / ie9.css
│   │   └── index.template.html
│   └── audio/
│       ├── AudioManager.ts     # 音频引擎与 WebAudio 打击音合成
│       ├── bpmDetector.ts      # 音频自动 BPM 检测
│       ├── brainwaveGenerator.ts # 基于音频特征的自动生谱
│       └── neonsynth/          # 内置曲目合成器音源库
├── beatmaps/               # （可选）你的谱面 / 封面 / 音乐源目录，见上文
├── public/
│   ├── beatmaps/           # update-beatmaps.mjs 生成的索引（构建时自动剔除，不进 dist）
│   └── sounds/             # （旧版）命中音效目录，构建时自动剔除；自定义请用皮肤包打击音
├── update-beatmaps.mjs     # 扫描 beatmaps/ 生成 beatmaps.json 的脚本
└── dist/                   # 构建产物（需自己build，部署用）
```

> 运行所需的谱面、音频等「外部内容」为可选资源；缺失时由内置示范内容 / 合成器音效兜底。这些个人内容默认被 `.gitignore` 忽略，不会随仓库提交。

---

## 常见问题

**Q：导入谱面后没有声音？**
A：确认已同时导入音频文件，或在展开的曲目卡片上用「更换音频」绑定音频（库根独立曲目同样支持）。未绑定音频时仍可游玩，只是播放合成器音。

**Q：为什么 HTTP 访问（如 iOS Safari 用 IP 访问）时导入报 `crypto.subtle` 错误？**
A：`crypto.subtle` 仅在 HTTPS / localhost 等安全上下文可用。已做兼容：HTTP 下自动退化为「不去重」的普通存储，导入不受影响（只是相同文件不会去重）。如需完整能力，请用 HTTPS 部署。

**Q：放置规则写了没反应？**
A：放置规则只在**新放置音符**那一刻套用，已放下的音符不会被改写；且规则存于本地（localStorage），每个浏览器 / 设备需各自配置。面板下方会显示行号级错误，有错的行会被跳过。

**Q：皮肤导入失败 / 不生效？**
A：检查压缩包内是否含 `skin.json`（含 `name`，且 `maps` 或 `sounds` 至少有一项），并确认 `maps` / `sounds` / `preview` 引用的文件确实存在于包内且路径一致。图片应为**灰度 + 透明通道**，运行时会被判定色着色；`sounds` 只接受 `mp3 / ogg / m4a / wav`。导入后还要在设置 → 皮肤里**启用**它（未启用任何包、或该槽位被更高优先级的包覆盖时，看到的是其它层的外观 / 音效）。

**Q：音符摆得不对齐 / 间隔太密？**
A：在编辑器里调大「吸附间隔」（如改为 1/4 拍）。吸附最小为 1/16 拍。

**Q：快速制谱总是识别成 Touch 而不是 Slide？**
A：Slide 要求「按下后第一拍内手指基本不动」。若第一拍就滑动，会被判定为 Touch。试着按住 1 拍再移动。

**Q：能多人 / 多指同时制谱吗？**
A：可以。编辑器支持多点触控，每根手指独立成一条轨迹。

---

## 许可证

本项目核心代码以MIT开源许可证的方式发布，欢迎学习、二次开发与分享。谱面、音频等外部内容请遵守各自作者的授权协议。
