import React, { useId } from 'react';

export type DefaultCoverVariant = 'album' | 'song' | 'downloads' | 'editor' | 'builtin';

interface DefaultCoverArtProps {
  variant: DefaultCoverVariant;
  accent: string;
}

/**
 * 缺省封面 3D 几何矢量图。
 * 统一以强调色 `accent` 驱动明暗面、边缘高光与环境光晕，
 * 分别表达：通用专辑（待设封面）、通用曲目（待设封面）、Downloads（下载来源）、Editor（编辑器保存）、Built-in（游戏内置 DEMO）。
 */
export const DefaultCoverArt: React.FC<DefaultCoverArtProps> = ({ variant, accent }) => {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');

  const idBase = `${uid}-base`;
  const idTopShade = `${uid}-top-shade`;
  const idGlow = `${uid}-glow`;
  const idGridFade = `${uid}-grid-fade`;
  const idFaceTop = `${uid}-face-top`;
  const idFaceLeft = `${uid}-face-left`;
  const idFaceRight = `${uid}-face-right`;
  const idFaceFront = `${uid}-face-front`;
  const idDisc = `${uid}-disc`;
  const idShadow = `${uid}-shadow`;
  const idSpec = `${uid}-spec`;

  return (
    <svg
      viewBox="0 0 420 560"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        {/* 与动态封面一致的深色底：顶部更暗，底部保留一点强调色环境光 */}
        <linearGradient id={idBase} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#01040a" />
          <stop offset="46%" stopColor="#020812" />
          <stop offset="78%" stopColor="#04111b" />
          <stop offset="100%" stopColor="#071822" />
        </linearGradient>

        {/* 顶部压暗层，让图标从暗场中浮出 */}
        <linearGradient id={idTopShade} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.72" />
          <stop offset="38%" stopColor="#000000" stopOpacity="0.28" />
          <stop offset="70%" stopColor="#000000" stopOpacity="0" />
        </linearGradient>

        {/* 中心强调色环境光晕 */}
        <radialGradient id={idGlow} cx="50%" cy="52%" r="52%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.40" />
          <stop offset="34%" stopColor={accent} stopOpacity="0.17" />
          <stop offset="70%" stopColor={accent} stopOpacity="0.05" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>

        {/* 上缘镜面扫光：图标上半部更清透、更有玻璃感 */}
        <linearGradient id={idSpec} x1="0%" y1="0%" x2="72%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.62" />
          <stop offset="28%" stopColor="#ffffff" stopOpacity="0.20" />
          <stop offset="58%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        {/* 背景等距网格径向渐隐遮罩 */}
        <radialGradient id={idGridFade} cx="50%" cy="46%" r="52%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="65%" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${uid}-mask`}>
          <rect x="0" y="0" width="420" height="560" fill={`url(#${idGridFade})`} />
        </mask>

        {/* 3D 几何体受光面（顶面最亮、左面过渡、右面背光、正面微透） */}
        <linearGradient id={idFaceTop} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
          <stop offset="38%" stopColor={accent} stopOpacity="0.84" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.48" />
        </linearGradient>

        <linearGradient id={idFaceLeft} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.56" />
          <stop offset="55%" stopColor={accent} stopOpacity="0.24" />
          <stop offset="100%" stopColor="#040b14" stopOpacity="0.94" />
        </linearGradient>

        <linearGradient id={idFaceRight} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.20" />
          <stop offset="100%" stopColor="#01050a" stopOpacity="0.98" />
        </linearGradient>

        <linearGradient id={idFaceFront} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
          <stop offset="48%" stopColor={accent} stopOpacity="0.10" />
          <stop offset="100%" stopColor="#030811" stopOpacity="0.92" />
        </linearGradient>

        <linearGradient id={idDisc} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.66" />
          <stop offset="30%" stopColor={accent} stopOpacity="0.78" />
          <stop offset="72%" stopColor="#07101c" stopOpacity="0.94" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.52" />
        </linearGradient>

        <radialGradient id={idShadow} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
          <stop offset="65%" stopColor="#000000" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 深色底 + 顶部压暗：与动态封面的暗场基调对齐 */}
      <rect x="0" y="0" width="420" height="560" fill={`url(#${idBase})`} />
      <rect x="0" y="0" width="420" height="560" fill={`url(#${idTopShade})`} />

      {/* 中心强调色环境光晕 */}
      <rect x="0" y="0" width="420" height="560" fill={`url(#${idGlow})`} />

      {/* 等距几何网格底纹（通过径向遮罩柔化边缘） */}
      <g mask={`url(#${uid}-mask)`} stroke={accent} strokeOpacity="0.12" strokeWidth="1" fill="none">
        {[-120, -60, 0, 60, 120, 180, 240].map((offset) => (
          <React.Fragment key={offset}>
            <line x1={0} y1={260 + offset * 0.58} x2={420} y2={18 + offset * 0.58} />
            <line x1={0} y1={18 + offset * 0.58} x2={420} y2={260 + offset * 0.58} />
          </React.Fragment>
        ))}
        {/* 透视同心菱形参考框 */}
        <polygon points="210,118 352,258 210,398 68,258" strokeOpacity="0.18" strokeDasharray="4 6" />
        <circle cx="210" cy="258" r="142" strokeOpacity="0.12" />
      </g>

      {/* 悬浮投影 */}
      <ellipse cx="210" cy="368" rx="108" ry="24" fill={`url(#${idShadow})`} />

      {/* 变体主体 */}
      {variant === 'album' && (
        <g>
          {/* 后方探出的 3D 唱片/棱镜圆盘 */}
          <g transform="translate(242, 232)">
            {/* 唱片厚度侧边 */}
            <ellipse cx="6" cy="5" rx="76" ry="76" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" />
            {/* 唱片正面 */}
            <circle cx="0" cy="0" r="76" fill={`url(#${idDisc})`} stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.4" />
            {/* 几何音轨同心环 */}
            <circle cx="0" cy="0" r="58" fill="none" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="18 8 6 8" />
            <circle cx="0" cy="0" r="42" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" />
            {/* 唱片中心棱面轴心 */}
            <polygon points="0,-16 14,-8 14,8 0,16 -14,8 -14,-8" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="4.5" fill="#070a10" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1" />
          </g>

          {/* 前方 3D 等距专辑封套（略微倾角，带虚线“待填充封面”取景框） */}
          <g>
            {/* 封套顶面厚度 */}
            <polygon
              points="108,188 122,178 264,196 250,206"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            {/* 封套右侧厚度 */}
            <polygon
              points="250,206 264,196 264,334 250,344"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            {/* 封套正面玻璃几何板 */}
            <polygon
              points="108,188 250,206 250,344 108,326"
              fill={`url(#${idFaceFront})`}
              stroke="#ffffff"
              strokeOpacity="0.48"
              strokeWidth="1.5"
            />
            {/* 封套内部斜切高光面 */}
            <polygon
              points="108,188 250,206 196,268 108,256"
              fill="#ffffff"
              fillOpacity="0.06"
            />
            {/* 空封面占位取景框（虚线框 + 四角直角标） */}
            <polygon
              points="126,208 232,221 232,324 126,311"
              fill="none"
              stroke={accent}
              strokeOpacity="0.65"
              strokeWidth="1.4"
              strokeDasharray="6 5"
            />
            {/* 取景框中心抽象几何“空相框/山棱”剪影 */}
            <polygon
              points="150,292 174,254 196,280 208,266 220,301"
              fill={accent}
              fillOpacity="0.22"
              stroke="#ffffff"
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            <circle cx="158" cy="240" r="8" fill={accent} fillOpacity="0.45" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1" />
          </g>

          {/* 封套上缘镜面扫光 */}
          <polygon
            points="108,188 250,206 250,258 108,240"
            fill={`url(#${idSpec})`}
            opacity="0.55"
          />

          {/* 悬浮几何碎片点缀 */}
          <polygon points="94,154 104,148 114,154 104,160" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1" />
          <polygon points="326,314 336,308 336,320 326,326" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.7" strokeWidth="1" />
        </g>
      )}

      {variant === 'song' && (
        <g>
          {/* 外围虚线等距菱形框（表达“曲目尚无封面”） */}
          <polygon
            points="210,136 322,248 210,360 98,248"
            fill="none"
            stroke={accent}
            strokeOpacity="0.45"
            strokeWidth="1.5"
            strokeDasharray="7 6"
          />
          {/* 四角直角取景定位线 */}
          <g stroke="#ffffff" strokeOpacity="0.58" strokeWidth="1.8" fill="none" strokeLinecap="round">
            <polyline points="122,188 122,166 144,166" />
            <polyline points="276,166 298,166 298,188" />
            <polyline points="122,308 122,330 144,330" />
            <polyline points="276,330 298,330 298,308" />
          </g>

          {/* 3D 等距八面体底座 / 声波晶体 */}
          <g>
            {/* 左下暗面 */}
            <polygon
              points="210,164 134,248 210,278"
              fill={`url(#${idFaceLeft})`}
              stroke={accent}
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            {/* 右下暗面 */}
            <polygon
              points="210,164 286,248 210,278"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            {/* 底部左棱 */}
            <polygon
              points="134,248 210,278 210,332"
              fill={`url(#${idFaceFront})`}
              stroke={accent}
              strokeOpacity="0.4"
              strokeWidth="1.2"
            />
            {/* 底部右棱 */}
            <polygon
              points="286,248 210,278 210,332"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.35"
              strokeWidth="1.2"
            />
          </g>

          {/* 前置 3D 挤出几何音符（八分音符棱柱） */}
          <g>
            {/* 音符符干 3D 柱体：左亮面 + 右暗面 + 顶面 */}
            <polygon points="212,186 226,180 226,274 212,280" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.2" />
            <polygon points="226,180 236,185 236,279 226,274" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.6" strokeWidth="1.2" />
            {/* 音符符尾 3D 折翼 */}
            <polygon points="226,180 264,198 264,218 226,200" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.2" />
            <polygon points="226,200 264,218 256,225 218,207" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.55" strokeWidth="1.1" />
            {/* 音符符头 3D 六角棱柱 */}
            <polygon
              points="170,278 196,264 222,276 196,292"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.72"
              strokeWidth="1.3"
            />
            <polygon
              points="170,278 196,292 196,308 170,294"
              fill={`url(#${idFaceLeft})`}
              stroke={accent}
              strokeOpacity="0.6"
              strokeWidth="1.2"
            />
            <polygon
              points="196,292 222,276 222,292 196,308"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
          </g>

          {/* 两侧 3D 阶梯声波条 */}
          <g>
            <polygon points="104,238 116,232 116,266 104,272" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1" />
            <polygon points="304,228 316,234 316,268 304,262" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.65" strokeWidth="1" />
          </g>

          {/* 音符晶体上缘镜面扫光 */}
          <polygon
            points="212,186 226,180 226,238 212,244"
            fill={`url(#${idSpec})`}
            opacity="0.72"
          />
          <polygon
            points="170,278 196,264 222,276 196,292"
            fill={`url(#${idSpec})`}
            opacity="0.30"
          />
        </g>
      )}

      {variant === 'downloads' && (
        <g>
          {/* 底部 3D 等距接收托盘 / 几何基座 */}
          <g>
            {/* 托盘外框顶面 */}
            <polygon
              points="210,276 312,318 210,360 108,318"
              fill={`url(#${idFaceFront})`}
              stroke="#ffffff"
              strokeOpacity="0.48"
              strokeWidth="1.4"
            />
            {/* 托盘左侧厚度 */}
            <polygon
              points="108,318 210,360 210,378 108,336"
              fill={`url(#${idFaceLeft})`}
              stroke={accent}
              strokeOpacity="0.6"
              strokeWidth="1.2"
            />
            {/* 托盘右侧厚度 */}
            <polygon
              points="210,360 312,318 312,336 210,378"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            {/* 托盘内凹槽发光菱形 */}
            <polygon
              points="210,290 282,318 210,346 138,318"
              fill={accent}
              fillOpacity="0.18"
              stroke={accent}
              strokeOpacity="0.72"
              strokeWidth="1.4"
            />
            {/* 两侧立体护栏 */}
            <polygon points="116,294 134,287 134,315 116,322" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.1" />
            <polygon points="304,294 286,287 286,315 304,322" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.6" strokeWidth="1.1" />
          </g>

          {/* 核心 3D 向下棱镜箭头 */}
          <g>
            {/* 箭杆顶面 */}
            <polygon points="210,162 232,172 210,182 188,172" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.2" />
            {/* 箭杆左面 */}
            <polygon points="188,172 210,182 210,248 188,238" fill={`url(#${idFaceLeft})`} stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.2" />
            {/* 箭杆右面 */}
            <polygon points="210,182 232,172 232,238 210,248" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" />

            {/* 箭头左翼顶斜面 */}
            <polygon points="154,234 188,220 210,230 176,244" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.2" />
            {/* 箭头右翼顶斜面 */}
            <polygon points="266,234 232,220 210,230 244,244" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.2" />
            {/* 箭头正面左三角 */}
            <polygon points="154,234 210,256 210,312" fill={`url(#${idFaceLeft})`} stroke="#ffffff" strokeOpacity="0.58" strokeWidth="1.3" />
            {/* 箭头正面右三角 */}
            <polygon points="266,234 210,256 210,312" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.65" strokeWidth="1.3" />
          </g>

          {/* 上方飘落的小型 3D 数据立方体 */}
          <g>
            {/* 小方块 1 */}
            <polygon points="168,144 180,138 192,144 180,150" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1" />
            <polygon points="168,144 180,150 180,162 168,156" fill={`url(#${idFaceLeft})`} />
            <polygon points="180,150 192,144 192,156 180,162" fill={`url(#${idFaceRight})`} />
            {/* 小方块 2 */}
            <polygon points="242,126 252,121 262,126 252,131" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1" />
            <polygon points="242,126 252,131 252,141 242,136" fill={`url(#${idFaceLeft})`} />
            <polygon points="252,131 262,126 262,136 252,141" fill={`url(#${idFaceRight})`} />
          </g>

          {/* 下行箭头与托盘的镜面高光 */}
          <polygon
            points="188,172 210,182 210,224 188,214"
            fill={`url(#${idSpec})`}
            opacity="0.62"
          />
          <polygon
            points="108,318 210,360 210,342 138,318"
            fill={`url(#${idSpec})`}
            opacity="0.28"
          />
        </g>
      )}

      {variant === 'editor' && (
        <g>
          {/* 3D 等距谱面轨道工作台 */}
          <g>
            {/* 工作台主平面 */}
            <polygon
              points="210,202 324,258 210,348 96,292"
              fill={`url(#${idFaceFront})`}
              stroke="#ffffff"
              strokeOpacity="0.48"
              strokeWidth="1.4"
            />
            {/* 左侧厚度 */}
            <polygon
              points="96,292 210,348 210,362 96,306"
              fill={`url(#${idFaceLeft})`}
              stroke={accent}
              strokeOpacity="0.58"
              strokeWidth="1.2"
            />
            {/* 右侧厚度 */}
            <polygon
              points="210,348 324,258 324,272 210,362"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            {/* 轨道分轨线与判定高亮线 */}
            <line x1="134" y1="262" x2="248" y2="318" stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" />
            <line x1="172" y1="232" x2="286" y2="288" stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" />
            <line x1="150" y1="302" x2="264" y2="232" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.6" />
          </g>

          {/* 轨道上挤出的 3D 音符方块（代表编谱事件块） */}
          <g>
            {/* 音符块 1（左前） */}
            <polygon points="154,274 176,262 198,273 176,285" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.72" strokeWidth="1.1" />
            <polygon points="154,274 176,285 176,297 154,286" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.6" strokeWidth="1" />
            <polygon points="176,285 198,273 198,285 176,297" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.55" strokeWidth="1" />

            {/* 音符块 2（中后） */}
            <polygon points="196,242 218,230 240,241 218,253" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" />
            <polygon points="196,242 218,253 218,266 196,255" fill={`url(#${idFaceLeft})`} stroke={accent} strokeOpacity="0.6" strokeWidth="1" />
            <polygon points="218,253 240,241 240,254 218,266" fill={`url(#${idFaceRight})`} stroke={accent} strokeOpacity="0.55" strokeWidth="1" />

            {/* 音符块 3（右前长条） */}
            <polygon points="214,290 250,268 270,278 234,300" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.1" />
            <polygon points="214,290 234,300 234,311 214,301" fill={`url(#${idFaceLeft})`} />
            <polygon points="234,300 270,278 270,289 234,311" fill={`url(#${idFaceRight})`} />
          </g>

          {/* 右上方悬停的 3D 棱柱刻笔 / 制谱光标 */}
          <g>
            {/* 笔尖发光点 */}
            <circle cx="218" cy="238" r="10" fill={accent} fillOpacity="0.28" />
            {/* 笔身左亮面 */}
            <polygon
              points="218,238 232,208 286,148 272,142 222,202"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.78"
              strokeWidth="1.2"
            />
            {/* 笔身右暗面 */}
            <polygon
              points="218,238 242,216 296,156 286,148 232,208"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.65"
              strokeWidth="1.2"
            />
            {/* 笔尾棱面帽 */}
            <polygon
              points="272,142 286,136 300,144 296,156 286,148"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="1.1"
            />
          </g>

          {/* 工作台与刻笔的镜面扫光 */}
          <polygon
            points="210,202 324,258 210,300 96,244"
            fill={`url(#${idSpec})`}
            opacity="0.34"
          />
          <polygon
            points="218,238 232,208 272,160 260,154 222,202"
            fill={`url(#${idSpec})`}
            opacity="0.46"
          />
        </g>
      )}

      {variant === 'builtin' && (
        <g>
          {/* 完整实线双层轨道环（表达“内置完整收录”，区别于虚线占位） */}
          <ellipse
            cx="210"
            cy="252"
            rx="124"
            ry="48"
            transform="rotate(-16 210 252)"
            fill="none"
            stroke={accent}
            strokeOpacity="0.52"
            strokeWidth="1.4"
          />
          <ellipse
            cx="210"
            cy="252"
            rx="98"
            ry="36"
            transform="rotate(20 210 252)"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.26"
            strokeWidth="1.1"
          />

          {/* 中心 3D 等距嵌套核心立方体（内置引擎内核） */}
          <g>
            {/* 外壳顶面 */}
            <polygon
              points="210,162 282,202 210,242 138,202"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.72"
              strokeWidth="1.3"
            />
            {/* 外壳左面 */}
            <polygon
              points="138,202 210,242 210,322 138,282"
              fill={`url(#${idFaceLeft})`}
              stroke="#ffffff"
              strokeOpacity="0.48"
              strokeWidth="1.3"
            />
            {/* 外壳右面 */}
            <polygon
              points="210,242 282,202 282,282 210,322"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.6"
              strokeWidth="1.3"
            />

            {/* 内部悬浮发光核心菱形 / DEMO 音符棱晶 */}
            <polygon
              points="210,188 242,206 210,224 178,206"
              fill="#ffffff"
              fillOpacity="0.22"
              stroke="#ffffff"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            {/* 正面镂空窗框 + 3D 播放三角棱柱（表达可游玩 DEMO） */}
            <polygon
              points="186,232 238,256 186,282"
              fill={`url(#${idFaceTop})`}
              stroke="#ffffff"
              strokeOpacity="0.85"
              strokeWidth="1.4"
            />
            <polygon
              points="186,282 238,256 238,266 186,292"
              fill={`url(#${idFaceRight})`}
              stroke={accent}
              strokeOpacity="0.7"
              strokeWidth="1.1"
            />
          </g>

          {/* 内核顶面镜面扫光 */}
          <polygon
            points="210,162 282,202 210,242 138,202"
            fill={`url(#${idSpec})`}
            opacity="0.42"
          />

          {/* 轨道上的 3D 音游菱形判定块（卫星节点） */}
          <g>
            <polygon points="104,264 118,256 132,264 118,272" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" />
            <polygon points="104,264 118,272 118,282 104,274" fill={`url(#${idFaceLeft})`} />
            <polygon points="118,272 132,264 132,274 118,282" fill={`url(#${idFaceRight})`} />

            <polygon points="292,212 304,205 316,212 304,219" fill={`url(#${idFaceTop})`} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" />
            <polygon points="292,212 304,219 304,228 292,221" fill={`url(#${idFaceLeft})`} />
            <polygon points="304,219 316,212 316,221 304,228" fill={`url(#${idFaceRight})`} />
          </g>
        </g>
      )}
    </svg>
  );
};
